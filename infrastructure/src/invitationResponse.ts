import { AppSyncIdentityCognito, AppSyncResolverEvent, Context } from 'aws-lambda';
import {
  AttributeValue,
  ConditionalCheckFailedException,
  DynamoDBClient,
  QueryCommand,
  UpdateItemCommand,
} from '@aws-sdk/client-dynamodb';
import { unmarshall } from '@aws-sdk/util-dynamodb';
import { Logger } from '@aws-lambda-powertools/logger';
import {
  EventPartitionItem,
  INVALID_INVITATION_MESSAGE,
  InvitationAction,
  InvitationCredentials,
  InvitationError,
  InvitationUpdate,
  decodePublicEventId,
  planInvitationResponse,
  toPlayer,
} from './invitations/respondToInvitation';

const dynamoClient = new DynamoDBClient({});
const logger = new Logger();

const TABLE_NAME = process.env.TABLE_NAME;

// generateAcceptToken() returns 32 bytes as base64url, which is 43 characters
const TOKEN_LENGTH = 43;

const ACTIONS: Record<string, InvitationAction> = {
  acceptInvitation: 'accept',
  declineInvitation: 'decline',
};

interface Arguments {
  input: {
    eventId: string;
    token?: string | null;
  };
}

const queryEventPartition = async (eventId: string): Promise<EventPartitionItem[]> => {
  const items: EventPartitionItem[] = [];
  let exclusiveStartKey: Record<string, AttributeValue> | undefined;

  do {
    const response = await dynamoClient.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        KeyConditionExpression: 'PK = :pk',
        ExpressionAttributeValues: { ':pk': { S: `event#${eventId}` } },
        ExclusiveStartKey: exclusiveStartKey,
      })
    );

    items.push(...(response.Items || []).map((item) => unmarshall(item)));
    exclusiveStartKey = response.LastEvaluatedKey;
  } while (exclusiveStartKey);

  return items;
};

const updateInvitation = async (update: InvitationUpdate, now: string): Promise<EventPartitionItem> => {
  // Accepting makes the person a player who joined now, declining takes that back
  const updateExpression =
    'SET #status = :status, respondedAt = :now' +
    (update.gsi2Sk !== null ? ', GSI2SK = :gsi2sk' : '') +
    (update.status === 'confirmed' ? ', joinedAt = :now' : ' REMOVE joinedAt');

  try {
    const response = await dynamoClient.send(
      new UpdateItemCommand({
        TableName: TABLE_NAME,
        Key: { PK: { S: update.pk }, SK: { S: update.sk } },
        UpdateExpression: updateExpression,
        // The token may have been replaced by a resent email since the item was read
        ConditionExpression:
          update.acceptTokenHash !== null ? 'acceptTokenHash = :hash AND #role = :invited' : '#role = :invited',
        ExpressionAttributeNames: { '#status': 'status', '#role': 'role' },
        ExpressionAttributeValues: {
          ':status': { S: update.status },
          ':now': { S: now },
          ...(update.acceptTokenHash !== null && { ':hash': { S: update.acceptTokenHash } }),
          ...(update.gsi2Sk !== null && { ':gsi2sk': { S: update.gsi2Sk } }),
          ':invited': { S: 'invited' },
        },
        ReturnValues: 'ALL_NEW',
      })
    );

    return unmarshall(response.Attributes || {});
  } catch (error) {
    if (error instanceof ConditionalCheckFailedException) {
      throw new InvitationError(INVALID_INVITATION_MESSAGE, 'UnauthorizedException');
    }
    throw error;
  }
};

/**
 * The token has priority, so an invitation link works no matter who is signed in. Without a token, only the
 * signed-in user can answer their own invitation. Calls with the API key have no identity.
 */
const getCredentials = (
  token: string | null | undefined,
  identity: AppSyncResolverEvent<Arguments>['identity']
): InvitationCredentials => {
  if (typeof token === 'string') {
    if (token.length !== TOKEN_LENGTH) {
      throw new InvitationError(INVALID_INVITATION_MESSAGE, 'UnauthorizedException');
    }

    return { token };
  }

  const userId = (identity as AppSyncIdentityCognito | null | undefined)?.sub;

  if (!userId) {
    throw new InvitationError(INVALID_INVITATION_MESSAGE, 'UnauthorizedException');
  }

  return { userId };
};

/**
 * Direct Lambda resolver of Mutation.acceptInvitation and Mutation.declineInvitation. The token from the
 * invitation email is enough, so it can be called with the API key, without signing in.
 * Errors thrown here are returned to the client as GraphQL errors with the error message.
 */
export const handler = async (event: AppSyncResolverEvent<Arguments>, context: Context) => {
  logger.addContext(context);

  if (!TABLE_NAME) {
    throw new Error('TABLE_NAME environment variable is not set');
  }

  const action = ACTIONS[event.info.fieldName];

  if (!action) {
    throw new Error(`Unsupported field ${event.info.parentTypeName}.${event.info.fieldName}`);
  }

  const { eventId: publicId, token } = event.arguments.input;

  const credentials = getCredentials(token, event.identity);
  const eventId = decodePublicEventId(publicId);
  const now = new Date();
  const items = await queryEventPartition(eventId);

  try {
    const { invite, update } = planInvitationResponse(items, eventId, credentials, action, now);

    if (update === null) {
      logger.info('Invitation already has the requested status', { event: { id: eventId }, action });
      return toPlayer(invite);
    }

    const updated = await updateInvitation(update, now.toISOString());

    // No email address in the logs, the invite is identified by the event and the action
    logger.info('Invitation answered', { event: { id: eventId }, action, status: update.status });

    return toPlayer(updated);
  } catch (error) {
    if (error instanceof InvitationError) {
      logger.info('Invitation response rejected', { event: { id: eventId }, action, reason: error.type });
    }
    throw error;
  }
};
