import { EventBridgeHandler, Context, DynamoDBRecord } from 'aws-lambda';
import {
  ConditionalCheckFailedException,
  DynamoDBClient,
  GetItemCommand,
  UpdateItemCommand,
} from '@aws-sdk/client-dynamodb';
import { AttributeValue } from '@aws-sdk/client-dynamodb';
import { unmarshall } from '@aws-sdk/util-dynamodb';
import { Logger } from '@aws-lambda-powertools/logger';
import { formatAddress, sendEmail } from './emails/sendEmail';
import { matchInvitation } from './emails/templates/matchInvitation';
import { generateAcceptToken, hashAcceptToken } from './invitations/acceptToken';

const dynamoClient = new DynamoDBClient({});
const logger = new Logger();

const TABLE_NAME = process.env.TABLE_NAME;
const FROM_ADDRESS = process.env.FROM_ADDRESS;
const FROM_NAME = process.env.FROM_NAME;
const WEBAPP_URL = process.env.WEBAPP_URL;

// Guest events and matches created before the duration field have no duration
const DEFAULT_DURATION_MINUTES = 60;

/**
 * Creates a new accept token for a pending invitation and stores only its hash on the invite item, replacing the
 * previous one. So when the email is sent again (a retry), only the link in the newest email works.
 * Returns null when the invitation is no longer pending (accepted, declined or deleted).
 */
const createAcceptToken = async (pk: string, sk: string): Promise<string | null> => {
  const token = generateAcceptToken();

  try {
    await dynamoClient.send(
      new UpdateItemCommand({
        TableName: TABLE_NAME,
        Key: { PK: { S: pk }, SK: { S: sk } },
        UpdateExpression: 'SET acceptTokenHash = :hash, acceptTokenCreatedAt = :now',
        ConditionExpression: 'attribute_exists(PK) AND #role = :invited AND #status = :pending',
        ExpressionAttributeNames: { '#role': 'role', '#status': 'status' },
        ExpressionAttributeValues: {
          ':hash': { S: hashAcceptToken(token) },
          ':now': { S: new Date().toISOString() },
          ':invited': { S: 'invited' },
          ':pending': { S: 'pending' },
        },
      })
    );
  } catch (error) {
    if (error instanceof ConditionalCheckFailedException) {
      return null;
    }
    throw error;
  }

  return token;
};

/**
 * Sends emails for events on the event bus. PlayerAddedToEvent is a new EventPlayer item in DynamoDB,
 * sent by an EventBridge Pipe from the table stream, so the detail is the DynamoDB stream record.
 */
export const handler: EventBridgeHandler<string, DynamoDBRecord, void> = async (event, context: Context) => {
  logger.addContext(context);

  if (!TABLE_NAME || !FROM_ADDRESS || !WEBAPP_URL) {
    throw new Error('TABLE_NAME, FROM_ADDRESS or WEBAPP_URL environment variable is not set');
  }

  if (event['detail-type'] !== 'PlayerAddedToEvent') {
    logger.warn('Unsupported event', { type: event['detail-type'] });
    return;
  }

  const newImage = event.detail.dynamodb?.NewImage;

  if (!newImage) {
    logger.warn('PlayerAddedToEvent event without the new item');
    return;
  }

  const player = unmarshall(newImage as Record<string, AttributeValue>);

  if (typeof player.email !== 'string' || player.email === '') {
    logger.info('Player has no email, skipping', { pk: player.PK, sk: player.SK });
    return;
  }

  const response = await dynamoClient.send(
    new GetItemCommand({ TableName: TABLE_NAME, Key: { PK: { S: player.PK }, SK: { S: player.PK } } })
  );

  if (!response.Item) {
    logger.warn('Match of the player not found, skipping', { pk: player.PK });
    return;
  }

  const match = unmarshall(response.Item);
  // Same public ID the webapp uses in the match page URL
  const publicId = Buffer.from(`event-${match.id}`).toString('base64');
  const isInvited = player.role === 'invited';
  let acceptUrl: string | undefined;
  let declineUrl: string | undefined;

  if (isInvited) {
    const token = await createAcceptToken(player.PK, player.SK);

    if (token === null) {
      logger.info('Invitation is no longer pending, skipping', { match: { id: match.id } });
      return;
    }

    // The token is in the fragment, so browsers do not send it to the server and it stays out of access logs
    // The same token authorizes accepting or declining, the action in the hash says which one
    const invitationUrl = `${WEBAPP_URL}/sk/pozvanka/${encodeURIComponent(publicId)}`;
    acceptUrl = `${invitationUrl}#action=accept&token=${token}`;
    declineUrl = `${invitationUrl}#action=decline&token=${token}`;
  }

  const email = matchInvitation({
    // Invited people have no name until they accept the invitation
    playerName: typeof player.name === 'string' ? player.name : '',
    isInvited,
    match: {
      id: match.id,
      name: match.name,
      description: match.description || '',
      place: match.place,
      court: match.court,
      startsAt: match.startsAt,
      timeZone: match.timeZone,
      duration: match.duration || DEFAULT_DURATION_MINUTES,
    },
    matchUrl: `${WEBAPP_URL}/sk/zapas/${encodeURIComponent(publicId)}`,
    acceptUrl,
    declineUrl,
  });

  await sendEmail(formatAddress(FROM_ADDRESS, FROM_NAME), player.email, email);

  logger.info('Match invitation sent', { match: { id: match.id }, role: player.role });
};
