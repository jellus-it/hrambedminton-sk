import { util } from '@aws-appsync/utils';

/**
 * Loads the EventPlayer items of the event into ctx.stash.players.
 */
export function request(ctx) {
  return {
    operation: 'Query',
    query: {
      expression: 'PK = :pk',
      expressionValues: util.dynamodb.toMapValues({ ':pk': `event#${ctx.source._id}` }),
    },
  };
}

export function response(ctx) {
  if (ctx.error) {
    util.error(ctx.error.message, ctx.error.type);
  }

  // The partition also contains the Event item itself
  ctx.stash.players = (ctx.result.items || []).filter((item) => item.Type === 'EventPlayer');

  return ctx.stash.players;
}
