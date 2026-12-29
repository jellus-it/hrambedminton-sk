import { isAcceptTokenValid } from './acceptToken';

export type InvitationAction = 'accept' | 'decline';

/** Error with a message that can be shown to the user as it is (Slovak, like the rest of the webapp) */
export class InvitationError extends Error {
  constructor(
    message: string,
    public readonly type: string
  ) {
    super(message);
    this.name = 'InvitationError';
  }
}

export const INVALID_INVITATION_MESSAGE = 'Pozvánka je neplatná alebo jej platnosť vypršala.';

/** Items of one event partition (PK = event#<id>): the Event item and its EventPlayer items */
export type EventPartitionItem = Record<string, unknown>;

export interface InvitationUpdate {
  pk: string;
  sk: string;
  status: 'confirmed' | 'declined';
  /**
   * Hash the update is conditioned on, so a token replaced in the meantime is not accepted.
   * Null when the invited user answered as the signed-in user, without a token.
   */
  acceptTokenHash: string | null;
  /**
   * New GSI2 sort key, which moves the event to another list of the user (User.events).
   * Null for invitations created before they had a user ID.
   */
  gsi2Sk: string | null;
}

/** What authorizes the answer: the token from the invitation email, or the ID of the signed-in user */
export type InvitationCredentials = { token: string } | { userId: string };

export interface InvitationResponsePlan {
  /** The invite item as it is now */
  invite: EventPartitionItem;
  /** Null when the invitation already has the requested status, so there is nothing to write */
  update: InvitationUpdate | null;
}

/**
 * Decides what accepting or declining an invitation does, from the items of the event partition.
 * The token can be used until the match starts, also to change the answer (accept, then decline, or back).
 */
export function planInvitationResponse(
  items: EventPartitionItem[],
  eventId: string,
  credentials: InvitationCredentials,
  action: InvitationAction,
  now: Date
): InvitationResponsePlan {
  const event = items.find((item) => item.SK === `event#${eventId}` && item.Type === 'Event');

  if (!event) {
    throw new InvitationError('Zápas neexistuje.', 'NotFoundError');
  }

  const invite = items.find(
    (item) =>
      item.Type === 'EventPlayer' &&
      item.role === 'invited' &&
      ('token' in credentials
        ? typeof item.acceptTokenHash === 'string' && isAcceptTokenValid(credentials.token, item.acceptTokenHash)
        : item.userId === credentials.userId)
  );

  if (!invite) {
    throw new InvitationError(INVALID_INVITATION_MESSAGE, 'UnauthorizedException');
  }

  if (typeof event.startsAt !== 'string' || Date.parse(event.startsAt) <= now.getTime()) {
    throw new InvitationError('Zápas už začal, na pozvánku už nie je možné odpovedať.', 'ValidationError');
  }

  const status = action === 'accept' ? 'confirmed' : 'declined';

  if (invite.status === status) {
    return { invite, update: null };
  }

  if (action === 'accept' && typeof event.maxPlayers === 'number') {
    const confirmedPlayers = items.filter((item) => item.Type === 'EventPlayer' && item.status === 'confirmed');

    if (confirmedPlayers.length >= event.maxPlayers) {
      throw new InvitationError('Zápas je už plný.', 'ConflictError');
    }
  }

  return {
    invite,
    update: {
      pk: invite.PK as string,
      sk: invite.SK as string,
      status,
      acceptTokenHash: 'token' in credentials ? (invite.acceptTokenHash as string) : null,
      gsi2Sk: invite.userId
        ? `${action === 'accept' ? 'joined' : 'declined'}#event#${event.startsAt}#${eventId}`
        : null,
    },
  };
}

/**
 * Event ID from the public ID the webapp uses in URLs: base64 of "event-<id>".
 */
export function decodePublicEventId(publicId: string): string {
  const decoded = Buffer.from(publicId, 'base64').toString('utf8');

  if (!decoded.startsWith('event-') || decoded.length <= 'event-'.length) {
    throw new InvitationError(INVALID_INVITATION_MESSAGE, 'ValidationError');
  }

  return decoded.substring('event-'.length);
}

/**
 * friend@example.com -> f***@example.com, the same as maskEmail in the Event.players resolver.
 */
function maskEmail(email: unknown): string {
  if (typeof email !== 'string' || email.length === 0) {
    return '';
  }

  return `${email.substring(0, 1)}***@${email.split('@').pop()}`;
}

/**
 * Invitation as the GraphQL Player type. The name is always the masked email address, the current name of the
 * player is returned only by the Event.players resolver. Never returns the full email address.
 */
export function toPlayer(item: EventPartitionItem) {
  return {
    id: item.userId || 'invitation',
    name: maskEmail(item.email),
    role: item.role || '',
    status: item.status || '',
    team: item.team || null,
    joinedAt: item.joinedAt || null,
    invitedAt: item.invitedAt || null,
  };
}
