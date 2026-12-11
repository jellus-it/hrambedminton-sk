import { util } from '@aws-appsync/utils';

export function request(ctx) {
  const eventId = ctx.source._id;

  return {
    operation: 'Query',
    query: {
      expression: 'PK = :pk',
      expressionValues: {
        ':pk': { S: `event#${eventId}` },
      },
    },
  };
}

export function response(ctx) {
  if (ctx.error) {
    util.error(ctx.error.message, ctx.error.type);
  }

  const items = ctx.result.items || [];

  // Filter out the event item itself (where SK = event#<id>)
  // Only include EventPlayer items (where Type = 'EventPlayer')
  const players = items.filter((item) => item.Type === 'EventPlayer');

  return players.map((item) => ({
    // Invited people have no user or guest ID until they accept, so their email identifies them
    id: item.guestId || item.userId || item.email || '',
    name: item.name || item.email || '',
    email: item.email || '',
    role: item.role || '',
    status: item.status || '',
    team: item.team || null,
    joinedAt: item.joinedAt || null,
    invitedAt: item.invitedAt || null,
  }));
}
