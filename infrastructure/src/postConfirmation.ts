import { randomBytes } from 'crypto';
import { Context, PostAuthenticationTriggerEvent, PostConfirmationTriggerEvent } from 'aws-lambda';
import { AdminSetUserPasswordCommand, CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';
import {
  ConditionalCheckFailedException,
  DynamoDBClient,
  GetItemCommand,
  UpdateItemCommand,
} from '@aws-sdk/client-dynamodb';
import { EventBridgeClient, PutEventsCommand } from '@aws-sdk/client-eventbridge';
import { Logger } from '@aws-lambda-powertools/logger';
import { DEFAULT_NAME, USER_GSI1PK, userGsi1Sk } from './users/user';

const client = new DynamoDBClient({});
// Cognito waits only ~5s for the trigger, so keep the publish short instead of using the SDK's default retries.
const eventBridgeClient = new EventBridgeClient({ maxAttempts: 2, requestHandler: { requestTimeout: 1000 } });
const cognitoClient = new CognitoIdentityProviderClient({
  maxAttempts: 2,
  requestHandler: { requestTimeout: 1500 },
});
const logger = new Logger();

const TABLE_NAME = process.env.TABLE_NAME;
const EVENT_BUS_NAME = process.env.EVENT_BUS_NAME;

type TriggerEvent = PostConfirmationTriggerEvent | PostAuthenticationTriggerEvent;

/**
 * Creates the User item in DynamoDB, or activates the one created when somebody invited the user. Runs after the
 * sign-up is confirmed, and after every sign-in, because invited users have no sign-up, and an account can also be
 * confirmed by a sign-in code (the user left before entering the first code).
 */
export const handler = async (event: TriggerEvent, context: Context): Promise<TriggerEvent> => {
  logger.addContext(context);

  if (!TABLE_NAME) {
    throw new Error('TABLE_NAME environment variable is not set');
  }

  const userId = event.request.userAttributes.sub;
  const email = event.request.userAttributes.email;
  const name = event.request.userAttributes.name || DEFAULT_NAME;
  const existingUser = await getUser(userId);
  let isActivated = false;

  if (existingUser === null || existingUser.status === 'invited') {
    // Before the user is activated, so a failed attempt is repeated at the next sign-in
    await replacePassword(event.userPoolId, event.userName);
    isActivated = await activateUser(userId, email, name);
  } else if (existingUser.gsi1Sk !== userGsi1Sk(email)) {
    // Created before users were indexed by email
    await updateEmailIndex(userId, email);
  }

  // Publish on every sign-up confirmation, including retries, so the event is not lost when an earlier run
  // timed out after the DynamoDB write. A retry can therefore send a duplicate event.
  // Sign-ins publish it only when they activated the user.
  if (event.triggerSource === 'PostConfirmation_ConfirmSignUp' || isActivated) {
    await publishUserSignedUp(userId, email);
  }

  return event;
};

const userKey = (userId: string) => ({ PK: { S: `user#${userId}` }, SK: { S: `user#${userId}` } });

const getUser = async (userId: string): Promise<{ status?: string; gsi1Sk?: string } | null> => {
  const { Item } = await client.send(
    new GetItemCommand({ TableName: TABLE_NAME, Key: userKey(userId), ConsistentRead: true })
  );

  return Item ? { status: Item.status?.S, gsi1Sk: Item.GSI1SK?.S } : null;
};

/**
 * Returns false when the user has been activated in the meantime (Cognito can run the trigger again).
 */
const activateUser = async (userId: string, email: string, name: string): Promise<boolean> => {
  try {
    await client.send(
      new UpdateItemCommand({
        TableName: TABLE_NAME,
        Key: userKey(userId),
        UpdateExpression:
          'SET GSI1PK = :gsi1pk, GSI1SK = :gsi1sk, #type = :type, id = :id, email = :email, #status = :active, ' +
          '#name = if_not_exists(#name, :name), createdAt = if_not_exists(createdAt, :now)',
        ConditionExpression: 'attribute_not_exists(PK) OR #status = :invited',
        ExpressionAttributeNames: { '#type': 'Type', '#status': 'status', '#name': 'name' },
        ExpressionAttributeValues: {
          ':gsi1pk': { S: USER_GSI1PK },
          ':gsi1sk': { S: userGsi1Sk(email) },
          ':type': { S: 'User' },
          ':id': { S: userId },
          ':email': { S: email },
          ':active': { S: 'active' },
          ':invited': { S: 'invited' },
          ':name': { S: name },
          ':now': { S: new Date().toISOString() },
        },
      })
    );

    logger.info(`User ${userId} activated in DynamoDB`);

    return true;
  } catch (error) {
    if (error instanceof ConditionalCheckFailedException) {
      logger.info(`User ${userId} is already active in DynamoDB`);
      return false;
    }

    logger.error('Error activating user in DynamoDB:', { user: { id: userId }, error });
    throw error;
  }
};

const updateEmailIndex = async (userId: string, email: string): Promise<void> => {
  await client.send(
    new UpdateItemCommand({
      TableName: TABLE_NAME,
      Key: userKey(userId),
      UpdateExpression: 'SET GSI1SK = :gsi1sk',
      ConditionExpression: 'attribute_exists(PK)',
      ExpressionAttributeValues: { ':gsi1sk': { S: userGsi1Sk(email) } },
    })
  );
};

/**
 * Sets a random password nobody knows. Anyone can call the Cognito sign-up API with somebody else's email address
 * and a password, which would keep working after the owner of the address confirms the account with a code.
 */
const replacePassword = async (userPoolId: string, username: string): Promise<void> => {
  await cognitoClient.send(
    new AdminSetUserPasswordCommand({
      UserPoolId: userPoolId,
      Username: username,
      // The suffix satisfies the password policy
      Password: `${randomBytes(32).toString('base64url')}aA1!`,
      Permanent: true,
    })
  );
};

const publishUserSignedUp = async (userId: string, email: string): Promise<void> => {
  if (!EVENT_BUS_NAME) {
    logger.warn('EVENT_BUS_NAME environment variable is not set, skipping event publishing');
    return;
  }

  try {
    const result = await eventBridgeClient.send(
      new PutEventsCommand({
        Entries: [
          {
            EventBusName: EVENT_BUS_NAME,
            Source: 'hrambedminton-sk.auth',
            DetailType: 'UserSignedUp',
            Detail: JSON.stringify({
              user: { id: userId, email: anonymizeEmail(email) },
            }),
          },
        ],
      })
    );

    if (result.FailedEntryCount) {
      logger.error('Failed to publish UserSignedUp event', { user: { id: userId }, entries: result.Entries });
    } else {
      logger.info('Published UserSignedUp event', { user: { id: userId } });
    }
  } catch (error) {
    logger.error('Failed to publish UserSignedUp event', { user: { id: userId }, error });
  }
};

const anonymizeEmail = (email: string): string => {
  const atIndex = email.lastIndexOf('@');
  const username = atIndex === -1 ? email : email.slice(0, atIndex);
  const domain = atIndex === -1 ? '' : email.slice(atIndex);

  if (username.length <= 2) {
    return '*'.repeat(username.length) + domain;
  }

  return username[0] + '*'.repeat(username.length - 2) + username[username.length - 1] + domain;
};
