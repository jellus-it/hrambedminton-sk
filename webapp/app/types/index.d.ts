type ID = string;

interface Player {
  email: string;
  name: string;
}

interface Guest {
  email: string;
  name: string;
}

interface Event {
  id: ID;
  name: string;
  description: string;
  date: string;
  time: string;
  timeZone: string;
  startsAt: string;
  duration: number | null;
  // Null when the event has no player limit
  maxPlayers: number | null;
  areGuestsAllowed: boolean;
  areUsersAllowed: boolean;
}

interface EventPlayer {
  id: ID;
  name: string;
  role: string;
  status: string;
  team: string;
  // Null for invited players who have not accepted yet
  joinedAt: string | null;
  invitedAt: string | null;
}

interface User {
  id?: ID;
  username?: string;
  email?: string;
  name?: string;
  accessToken: string;
  idToken: string;
  meta?: Record<string, string | number | boolean>;
}
