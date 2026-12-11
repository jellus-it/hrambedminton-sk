import { createHash, randomBytes, timingSafeEqual } from 'crypto';

// 256 bits, so the token cannot be guessed
const TOKEN_BYTES = 32;

/**
 * Random token that authorizes accepting one invitation. Only its hash is stored (see hashAcceptToken),
 * the token itself is only in the invitation email. URL-safe, so it can be put in a link as it is.
 */
export function generateAcceptToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

/**
 * SHA-256 of the token, hex encoded. Stored on the invite item as acceptTokenHash. A plain hash without salt is
 * enough, because the token is random and long, not a password.
 */
export function hashAcceptToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/**
 * Compares a token from an accept request with the stored hash in constant time.
 */
export function isAcceptTokenValid(token: string, storedHash: string): boolean {
  const actual = Buffer.from(hashAcceptToken(token), 'hex');
  const expected = Buffer.from(storedHash, 'hex');

  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
