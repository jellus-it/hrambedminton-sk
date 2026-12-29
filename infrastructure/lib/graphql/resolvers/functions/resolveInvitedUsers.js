import { util, runtime } from '@aws-appsync/utils';

/**
 * Calls the resolveInvitedUsers Lambda, which returns the user ID of each invited email address and creates users
 * for the unknown ones. Expects ctx.stash.invitedEmails from the Mutation.createEvent resolver and ctx.stash.user
 * from getCurrentUser, stores the result in ctx.stash.invitedUsers.
 */
export function request(ctx) {
  const ownerEmail = (ctx.stash.user.email || '').toLowerCase();
  const emails = (ctx.stash.invitedEmails || []).filter((email) => email !== ownerEmail);

  ctx.stash.invitedUsers = [];

  if (emails.length === 0) {
    runtime.earlyReturn([]);
  }

  return {
    operation: 'Invoke',
    payload: { emails },
  };
}

export function response(ctx) {
  if (ctx.error) {
    // The message can contain details of AWS errors
    util.error('Unable to invite the players', 'InternalError');
  }

  ctx.stash.invitedUsers = ctx.result;

  return ctx.result;
}
