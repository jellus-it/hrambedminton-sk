import type { Client } from 'urql';
import { DEFAULT_PLAYER_NAME } from '../constants';

export interface Me {
  id: string;
  email: string;
  name: string;
}

export const MeQuery = `
  query Me {
    me {
      id
      email
      name
    }
  }
`;

export const UpdateMeMutation = `
  mutation UpdateMe($input: UpdateMeInput!) {
    updateMe(input: $input) {
      id
      email
      name
    }
  }
`;

export async function getMe(client: Client): Promise<Me> {
  // Skips the cache, which can still hold the previously signed-in user
  const result = await client.query<{ me: Me }>(MeQuery, {}, { requestPolicy: 'network-only' }).toPromise();

  if (result.error || !result.data) {
    throw result.error ?? new Error('Unable to load the signed-in user!');
  }

  return result.data.me;
}

/**
 * New accounts have the default name until the user enters their own.
 */
export function hasName(me: Me): boolean {
  return me.name !== DEFAULT_PLAYER_NAME;
}
