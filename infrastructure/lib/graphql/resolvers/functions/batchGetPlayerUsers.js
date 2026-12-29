import { util, runtime } from '@aws-appsync/utils';

// BatchGetItem limit. Players over it are shown with the name stored in the EventPlayer item.
const MAX_KEYS = 100;

/**
 * Loads the User items of confirmed players, for their current names. Skipped when the names are not requested,
 * e.g. in lists that only count the players.
 */
export function request(ctx) {
  const userIds = ctx.stash.players
    .filter((player) => player.userId && player.status === 'confirmed')
    .map((player) => player.userId)
    .slice(0, MAX_KEYS);

  // BatchGetItem fails without keys
  if (userIds.length === 0 || !ctx.info.selectionSetList.includes('name')) {
    runtime.earlyReturn([]);
  }

  const tables = {};
  tables[ctx.env.TABLE_NAME] = {
    keys: userIds.map((id) => util.dynamodb.toMapValues({ PK: `user#${id}`, SK: `user#${id}` })),
  };

  return {
    operation: 'BatchGetItem',
    tables,
  };
}

export function response(ctx) {
  if (ctx.error) {
    util.error(ctx.error.message, ctx.error.type);
  }

  return ctx.result.data[ctx.env.TABLE_NAME] || [];
}
