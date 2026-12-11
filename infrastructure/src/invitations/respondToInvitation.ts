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
  /** Hash the update is conditioned on, so a token replaced in the meantime is not accepted */
  acceptTokenHash: string;
}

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
  token: string,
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
      typeof item.SK === 'string' &&
      item.SK.startsWith('invite#') &&
      typeof item.acceptTokenHash === 'string' &&
      isAcceptTokenValid(token, item.acceptTokenHash)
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
      acceptTokenHash: invite.acceptTokenHash as string,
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
 * EventPlayer item as the GraphQL Player type, the same mapping as the Event.players resolver.
 */
export function toPlayer(item: EventPartitionItem) {
  return {
    id: item.guestId || item.userId || item.email || '',
    name: item.name || item.email || '',
    email: item.email || '',
    role: item.role || '',
    status: item.status || '',
    team: item.team || null,
    joinedAt: item.joinedAt || null,
    invitedAt: item.invitedAt || null,
  };
}
