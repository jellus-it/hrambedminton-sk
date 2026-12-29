# User Management

## Architecture Decision: Dual User Storage

Users are stored in **both** AWS Cognito and DynamoDB, each serving different purposes.

### AWS Cognito Purpose

Handles authentication and identity management:
- One-time sign-in codes sent by email (through SES)
- Authentication tokens and sessions
- Account creation and sign-in
- Email/phone verification
- User pool attributes (the `name` attribute is only a placeholder, see below)

### DynamoDB Purpose

Handles application data and relationships:
- User records for relational queries
- Event ownership and participation
- Complex query patterns via GSI
- High-performance data access
- Single-table design consistency

## Why Store Users in Both?

### 1. Relational Data
Events, EventPlayer, and other entities need to reference users:
```json
{
  "PK": "event#a1b2c3d4-...",
  "SK": "event#a1b2c3d4-...",
  "ownerId": "550e8400-..."  // References user in DynamoDB
}
```

### 2. Query Patterns
Application requires efficient queries:
- Get all events for a user (uses GSI: `user#<id>`)
- Get all players in an event (query by PK: `event#<id>`)
- Get upcoming events for a user (GSI with date sorting)

Cognito API is not designed for these application-level queries.

### 3. Performance
- DynamoDB: Single-digit millisecond latency
- Cognito API: Slower, rate-limited, requires HTTP calls
- Caching user data in DynamoDB avoids repeated Cognito lookups

### 4. Single-Table Design
Access patterns require user records co-located with events in the same table for efficient GSI queries.

## Implementation Pattern

### User Creation Flow

There is no separate sign-up, the sign-in page also creates accounts:

1. User enters an email address, and the webapp calls Cognito `SignUp` without a password
   - New address: the account is created and Cognito sends a code
   - Existing address (`UsernameExistsException`): the webapp starts a sign-in with an email code (`EMAIL_OTP`)
2. User enters the code and is signed in
3. Cognito PostConfirmation trigger fires Lambda, which creates the User item in DynamoDB using Cognito `sub` as ID.
   The same Lambda runs after every sign-in (PostAuthentication) and creates the item if it is missing, or activates
   an invited user, because an account can also be confirmed by a sign-in code.
   Before that it replaces the account's password with a random one. Otherwise somebody could sign up through the
   Cognito API with another person's email and a known password, and keep access after the owner confirms it.
4. The name is `Hráč` at first. While it is, the webapp asks for a name after the sign-in and saves it
   with the `updateMe` mutation.

### Invited Users

An invitation needs a user ID, also for people who have never signed in. When somebody invites an unknown email address,
the `resolveInvitedUsers` Lambda (a step of `createEvent`) creates:

- a Cognito user without a password (`AdminCreateUser`, no message is sent)
- a User item with status `invited`

The ID never changes, so matches do not have to be moved when the person signs in for the first time. The sign-in page
sends them a sign-in code, and the PostAuthentication trigger changes the status to `active`. Items without a status are
active users created before it was added.

Accounts for mistyped addresses are not cleaned up yet. They keep the status `invited`.

### User Record Structure

```json
{
  "PK": "user#550e8400-e29b-41d4-a716-446655440000",
  "SK": "user#550e8400-e29b-41d4-a716-446655440000",
  "Type": "User",
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "email": "player@example.com",
  "name": "John Doe",
  "status": "active",
  "createdAt": "2026-01-04T10:00:00Z"
}
```

### Data Ownership

| Data Type | Stored In | Source of Truth |
| --------- | --------- | --------------- |
| Auth tokens, sessions | Cognito | Cognito |
| Email verification status | Cognito | Cognito |
| User ID (`sub`) | Both | Cognito |
| Email | Both | Cognito (cached in DynamoDB) |
| Name | DynamoDB | DynamoDB |
| User relationships | DynamoDB | DynamoDB |
| Event ownership | DynamoDB | DynamoDB |

### Synchronization

- Cognito is the source of truth for the email address
- DynamoDB is the source of truth for the name. The user pool requires a `name` attribute, which cannot be changed on an
  existing pool, so the webapp fills in `Hráč` and never updates it
- Matches show the current name from the User item. The copy in the EventPlayer item is used only if the user is missing
- Changes to the email in Cognito should propagate to DynamoDB via Lambda triggers
- DynamoDB user records should use Cognito `sub` as the immutable ID
- Never store authentication credentials in DynamoDB

## What NOT to Store in DynamoDB

- Passwords or password hashes
- Authentication tokens (access, refresh, ID tokens)
- MFA secrets or recovery codes
- Email/phone verification tokens
- Session data

These are security-sensitive and handled entirely by Cognito.
