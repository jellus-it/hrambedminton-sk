import { Context } from 'aws-lambda';
import {
  AdminCreateUserCommand,
  AdminGetUserCommand,
  AttributeType,
  CognitoIdentityProviderClient,
  UsernameExistsException,
} from '@aws-sdk/client-cognito-identity-provider';
import {
  ConditionalCheckFailedException,
  DynamoDBClient,
  PutItemCommand,
  QueryCommand,
} from '@aws-sdk/client-dynamodb';
import { Logger } from '@aws-lambda-powertools/logger';
import { DEFAULT_NAME, USER_GSI1PK, userGsi1Sk } from './users/user';

const dynamoClient = new DynamoDBClient({});
// More attempts than the default, because Cognito limits how many users can be created per second
const cognitoClient = new CognitoIdentityProviderClient({ maxAttempts: 5 });
const logger = new Logger();

const TABLE_NAME = process.env.TABLE_NAME;
const USER_POOL_ID = process.env.USER_POOL_ID;

const CONCURRENCY = 5;

interface Input {
  /** Lowercased and without duplicates */
  emails: string[];
}

export interface InvitedUser {
  email: string;
  userId: string;
}

const findUserId = async (email: string): Promise<string | null> => {
  const { Items } = await dynamoClient.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :pk AND GSI1SK = :sk',
      ExpressionAttributeValues: { ':pk': { S: USER_GSI1PK }, ':sk': { S: userGsi1Sk(email) } },
      Limit: 1,
    })
  );

  return Items?.[0]?.id?.S ?? null;
};

const getSub = (attributes: AttributeType[] | undefined): string => {
  const sub = attributes?.find((attribute) => attribute.Name === 'sub')?.Value;

  if (!sub) {
    throw new Error('Cognito user has no sub attribute');
  }

  return sub;
};

/**
 * Creates a Cognito user without a password and without sending any message. The invited person can sign in
 * with an email code any time later and keeps this user ID. Cognito allows only one user per email address,
 * so it also decides which ID is used when the same address is invited twice at once.
 */
const createCognitoUser = async (email: string): Promise<string> => {
  try {
    const { User } = await cognitoClient.send(
      new AdminCreateUserCommand({
        UserPoolId: USER_POOL_ID,
        Username: email,
        MessageAction: 'SUPPRESS',
        UserAttributes: [
          { Name: 'email', Value: email },
          // Sign-in codes are sent only to verified addresses. Entering the code proves who owns the address.
          { Name: 'email_verified', Value: 'true' },
          { Name: 'name', Value: DEFAULT_NAME },
        ],
      })
    );

    return getSub(User?.Attributes);
  } catch (error) {
    if (!(error instanceof UsernameExistsException)) {
      throw error;
    }

    const { UserAttributes } = await cognitoClient.send(
      new AdminGetUserCommand({ UserPoolId: USER_POOL_ID, Username: email })
    );

    return getSub(UserAttributes);
  }
};

const createInvitedUser = async (email: string, userId: string): Promise<void> => {
  try {
    await dynamoClient.send(
      new PutItemCommand({
        TableName: TABLE_NAME,
        Item: {
          PK: { S: `user#${userId}` },
          SK: { S: `user#${userId}` },
          GSI1PK: { S: USER_GSI1PK },
          GSI1SK: { S: userGsi1Sk(email) },
          Type: { S: 'User' },
          id: { S: userId },
          email: { S: email },
          name: { S: DEFAULT_NAME },
          // Changed to active by the post confirmation Lambda at the first sign-in
          status: { S: 'invited' },
          createdAt: { S: new Date().toISOString() },
        },
        ConditionExpression: 'attribute_not_exists(PK)',
      })
    );

    logger.info('Invited user created', { user: { id: userId } });
  } catch (error) {
    // The user exists, but was not found in the index yet
    if (!(error instanceof ConditionalCheckFailedException)) {
      throw error;
    }
  }
};

const resolveUser = async (email: string): Promise<InvitedUser> => {
  const existingId = await findUserId(email);

  if (existingId !== null) {
    return { email, userId: existingId };
  }

  const userId = await createCognitoUser(email);
  await createInvitedUser(email, userId);

  return { email, userId };
};

/**
 * Step of the Mutation.createEvent pipeline: finds the user of each invited email address, and creates one
 * if there is none, so that invitations always reference a user ID.
 */
export const handler = async (event: Input, context: Context): Promise<InvitedUser[]> => {
  logger.addContext(context);

  if (!TABLE_NAME || !USER_POOL_ID) {
    throw new Error('TABLE_NAME or USER_POOL_ID environment variable is not set');
  }

  const users: InvitedUser[] = [];

  for (let i = 0; i < event.emails.length; i += CONCURRENCY) {
    users.push(...(await Promise.all(event.emails.slice(i, i + CONCURRENCY).map(resolveUser))));
  }

  return users;
};
