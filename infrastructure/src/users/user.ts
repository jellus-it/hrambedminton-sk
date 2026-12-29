/** The same as DEFAULT_PLAYER_NAME in the webapp, which asks users with this name to enter their own */
export const DEFAULT_NAME = 'Hráč';

/** All User items are in one GSI1 partition, sorted by email address, so a user can be found by it */
export const USER_GSI1PK = 'type#user';

export function userGsi1Sk(email: string): string {
  return `email#${email.toLowerCase()}`;
}
