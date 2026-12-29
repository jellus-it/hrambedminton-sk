# Database

## Naming convention

* Database attributes use camelCase (e.g., `createdAt`, `eventType`)
* PK, SK and GSI keys use `#` as delimiter (e.g., `user#<id>`, `startsAt#2026-01-15T17:00:00.000Z`)
* Entity prefixes are lowercase (e.g., `user#`, `event#`, `guest#`, `owner#`, `email#`)

### Single Table Design

| PK | SK | GSI1PK | GSI1SK | GSI2PK | GSI2SK | team | Attributes |
| -- | -- | ------ | ------ | ------ | ------ | ---- | ---------- |
| user#<user ID> | user#<user ID> | type#user | email#<email> | - | - | - | id, email, name, status, createdAt |
| event#<event ID> | event#<event ID> | type#event | startsAt#<startsAt>#<event ID> | owner#<user ID> | startsAt#<startsAt> | - | name, description, place, date, time, timeZone, startsAt, maxPlayers?, areGuestsAllowed, areUsersAllowed |
| event#<event ID> | user#<user ID> | type#eventPlayer | joinedAt#<joinedAt> | user#<user ID> | owner#event#<startsAt>#<event ID> or joined#event#<startsAt>#<event ID> | A | role, status, joinedAt |
| event#<event ID> | guest#<guest ID> | type#eventPlayer | joinedAt#<joinedAt> | email#<email> | event#<startsAt>#<event ID> | B | role, status, joinedAt |
| event#<event ID> | user#<user ID> (invited) | type#eventPlayer | invitedAt#<invitedAt> | user#<user ID> | invited#event#<startsAt>#<event ID>, joined#… or declined#… | - | userId, email, role, status, invitedAt, invitedBy, acceptTokenHash, acceptTokenCreatedAt, respondedAt?, joinedAt? |
| user#<user ID> | event#<event ID> | - | - | - | - | - | role, status |

### Indexes

* `GSI1` - all items of one entity type, sorted by date (users by email). Used for listing (the `events` query, admin).
  * `type#user` sorted by `email#<email>` (lowercase), used to find a user by email. The index does not guarantee
    that the address is unique, Cognito does.
  * `type#event` sorted by `startsAt#<startsAt>#<event ID>` (unique, used as the cursor of the `events` query)
  * `type#eventPlayer` sorted by `joinedAt#<joinedAt>`, invitations by `invitedAt#<invitedAt>`
  
  Each type is one partition, which is fine for now; split it by month (`type#event#2026-01`) if it ever gets too hot.
* `GSI2` - relations, sorted by start:
  * `owner#<id>` - Event items of an owner
  * `user#<id>` - EventPlayer items of a registered user. The sort key starts with the relation:
    `owner#event#<startsAt>#<event ID>` for events the user created, `joined#event#<startsAt>#<event ID>` for
    events they joined, `invited#event#…` for unanswered and `declined#event#…` for declined invitations.
    Used by `me { events(filter: OWNED | JOINED | INVITED) }`, one exact range query per filter.
  * `email#<email>` - EventPlayer items of a guest (and of invitations created before they had a user ID)

### Detailed Item Examples

User Item:

```json
{
  "PK": "user#550e8400-e29b-41d4-a716-446655440000",
  "SK": "user#550e8400-e29b-41d4-a716-446655440000",
  "GSI1PK": "type#user",
  "GSI1SK": "email#player@example.com",
  "Type": "User",
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "email": "player@example.com",
  "name": "John Doe",
  "status": "active",
  "createdAt": "2026-01-04T10:00:00Z"
}
```

Event Item:

```json
{
  "PK": "event#a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "SK": "event#a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "GSI1PK": "type#event",
  "GSI1SK": "startsAt#2026-01-15T17:00:00.000Z#a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "GSI2PK": "owner#550e8400-e29b-41d4-a716-446655440000",
  "GSI2SK": "startsAt#2026-01-15T17:00:00.000Z",
  "Type": "Event",
  "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "eventType": "doubles",
  "name": "Wednesday evening doubles",
  "description": "Wednesday evening doubles",
  "place": "Športová hala",
  "date": "2026-01-15",
  "time": "18:00:00",
  "timeZone": "Europe/Bratislava",
  "startsAt": "2026-01-15T17:00:00.000Z",
  "maxPlayers": 4,
  "areGuestsAllowed": false,
  "areUsersAllowed": true,
  "court": "1",
  "ownerId": "550e8400-e29b-41d4-a716-446655440000",
  "createdAt": "2026-01-04T10:00:00Z"
}
```

EventPlayer (registered player) Item:

```json
{
  "PK": "event#a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "SK": "user#550e8400-e29b-41d4-a716-446655440000",
  "GSI1PK": "type#eventPlayer",
  "GSI1SK": "joinedAt#2026-01-04T10:00:00.000Z",
  "GSI2PK": "user#550e8400-e29b-41d4-a716-446655440000",
  "GSI2SK": "owner#event#2026-01-15T17:00:00Z#a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "Type": "EventPlayer",
  "team": "A",
  "role": "owner",
  "status": "confirmed",
  "joinedAt": "2026-01-04T10:00:00Z",
  "userId": "550e8400-e29b-41d4-a716-446655440000",
  "name": "John Doe",
  "email": "player@example.com"
}
```

EventPlayer (guest player) Item:

```json
{
  "PK": "event#a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "SK": "guest#b2c3d4e5-f6a7-8901-bcde-f23456789012",
  "GSI1PK": "type#eventPlayer",
  "GSI1SK": "joinedAt#2026-01-04T10:00:00.000Z",
  "GSI2PK": "email#guest@example.com",
  "GSI2SK": "event#2026-01-15T17:00:00.000Z#a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "Type": "EventPlayer",
  "team": "B",
  "role": "attendee",
  "status": "confirmed",
  "joinedAt": "2026-01-04T10:00:00Z",
  "guestId": "b2c3d4e5-f6a7-8901-bcde-f23456789012",
  "name": "Jane Smith",
  "email": "guest@example.com"
}
```

EventPlayer (invitation) Item:

```json
{
  "PK": "event#a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "SK": "user#c3d4e5f6-a7b8-9012-cdef-345678901234",
  "GSI1PK": "type#eventPlayer",
  "GSI1SK": "invitedAt#2026-01-04T10:00:00.000Z",
  "GSI2PK": "user#c3d4e5f6-a7b8-9012-cdef-345678901234",
  "GSI2SK": "invited#event#2026-01-15T17:00:00.000Z#a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "Type": "EventPlayer",
  "role": "invited",
  "status": "pending",
  "invitedAt": "2026-01-04T10:00:00.000Z",
  "invitedBy": "550e8400-e29b-41d4-a716-446655440000",
  "userId": "c3d4e5f6-a7b8-9012-cdef-345678901234",
  "email": "friend@example.com",
  "acceptTokenHash": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
  "acceptTokenCreatedAt": "2026-01-04T10:00:02.000Z"
}
```

Invitations are created by `createEvent` from `invitedEmails`, one per address (lowercased, without duplicates and
without the owner's address). They always reference a user: for an unknown address, `createEvent`
first creates a Cognito user and a User item with status `invited` (see `USER_MANAGEMENT.md`). Like every new
EventPlayer item, each one triggers an invitation email (DynamoDB stream → EventBridge Pipe → event bus → Lambda).

Events are public, so the API never returns the players' email addresses. For an unanswered or
declined invitation it returns a masked address (`f***@example.com`) as the name and no user ID, also when the person is
registered: otherwise anyone could find out who an address belongs to by inviting it. Confirmed players are shown with
the current name from their User item.

Older invitations have `SK: invite#<email>` and no user ID. Their links still work, but they are not in anyone's list of
matches.

#### Accept token

The email Lambda generates a random 256-bit token (`src/invitations/acceptToken.ts`) for each pending invitation,
stores only its SHA-256 hash as `acceptTokenHash` and puts the token itself into the "Prijať pozvánku" and "Odmietnuť pozvánku" links in the
email: `<webapp>/sk/pozvanka/<public event ID>#action=accept&token=<token>` (or `action=decline`). The token is in the URL fragment, so it is not sent to
the server or written to access logs. The plain token is never stored, so it cannot be read from the table, the
stream, the event bus or the dead-letter queue.

* A new token replaces the previous one, so after a resent email only the newest link works.
* No token is created when the invitation is no longer pending.
* `acceptInvitation` and `declineInvitation` (Lambda resolver `src/invitationResponse.ts`, because AppSync JS
  resolvers cannot hash) query the event partition, find the invite whose `acceptTokenHash` matches the hash of the
  token (`isAcceptTokenValid`), or without a token the invite of the signed-in user, and update it. The relation in
  `GSI2SK` changes too, which moves the match to another list of the user:
  * accept: `status = confirmed`, `joinedAt` and `respondedAt` set to now. Rejected when `maxPlayers` is set and
    that many players are already confirmed.
  * decline: `status = declined`, `respondedAt` set to now, `joinedAt` removed.
* The token works until the match starts, also to change the answer. Answering with the current status changes
  nothing. The token is not removed after use.

### Event options

* `maxPlayers` - optional, missing when the event has no player limit. Invitations do not count toward it.
* `areGuestsAllowed` - guests (people without an account) can join the event. Missing means `false`.
* `areUsersAllowed` - registered users can join the event without an invitation. Missing means `false`.

### Event date and time

* `date` and `time` are the wall-clock time at the venue, as players see it (`time` is always `HH:mm:ss`)
* `timeZone` is the IANA time zone of the venue (e.g. `Europe/Bratislava`), defaults to `Europe/Bratislava`
* `startsAt` is the same moment in UTC (ISO 8601), used for sorting (GSI1SK) and for checking if the event has started

### Player Role & Status

Roles:
* `owner` - Created the event
* `invited` - Was invited to the event
* `attendee` - Joined the event

Status:
* `pending` - Invitation pending
* `confirmed` - Player confirmed attendance
* `declined` - Player declined invitation
