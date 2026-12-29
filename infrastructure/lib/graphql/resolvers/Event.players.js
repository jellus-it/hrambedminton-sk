// Name of users who have not entered one yet, the same as DEFAULT_NAME in src/users/user.ts
const DEFAULT_NAME = 'Hráč';

/**
 * friend@example.com -> f***@example.com. The same as maskEmail in src/invitations/respondToInvitation.ts.
 */
function maskEmail(email) {
  if (!email) {
    return '';
  }

  const parts = email.split('@');

  return `${email.substring(0, 1)}***@${parts[parts.length - 1]}`;
}

/**
 * Current name of confirmed players. People who have not accepted the invitation are always masked, also when they
 * are registered: otherwise anyone could find out the name behind an email address by inviting it.
 */
function getName(player, userNames) {
  const isInvited = player.role === 'invited';

  if (isInvited && player.status !== 'confirmed') {
    return maskEmail(player.email);
  }

  const name = userNames[player.userId] || player.name;

  // The masked address tells the invited players without a name apart
  if (!name || (isInvited && name === DEFAULT_NAME)) {
    return maskEmail(player.email) || DEFAULT_NAME;
  }

  return name;
}

/**
 * Unanswered and declined invitations have no user ID, because it would link the email address to the matches the
 * person plays under their name.
 */
function getId(player, index) {
  if (player.role === 'invited' && player.status !== 'confirmed') {
    return `invitation-${index}`;
  }

  // Invitations created before they had a user ID have no ID other than the email address
  return player.guestId || player.userId || `invitation-${index}`;
}

/**
 * Pipeline resolver: queryEventPlayers loads the EventPlayer items and batchGetPlayerUsers their User items.
 * Events are public, so the players' email addresses must not be returned in any field.
 */
export function request() {
  return {};
}

export function response(ctx) {
  const userNames = {};

  (ctx.prev.result || []).forEach((user) => {
    if (user) {
      userNames[user.id] = user.name;
    }
  });

  return ctx.stash.players.map((item, index) => ({
    id: getId(item, index),
    name: getName(item, userNames),
    role: item.role || '',
    status: item.status || '',
    team: item.team || null,
    joinedAt: item.joinedAt || null,
    invitedAt: item.invitedAt || null,
  }));
}
