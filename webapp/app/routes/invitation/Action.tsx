import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useMutation } from 'urql';
import { Alert, Spinner } from '@heroui/react';
import logger from '../../logger';

// The input and the returned fields are not final yet, the backend mutations do not exist
const AcceptMutation = `
  mutation AcceptInvitation($input: AcceptInvitationInput!) {
    acceptInvitation(input: $input) {
      id
    }
  }
`;

const DeclineMutation = `
  mutation DeclineInvitation($input: DeclineInvitationInput!) {
    declineInvitation(input: $input) {
      id
    }
  }
`;

type InvitationAction = 'accept' | 'decline';

type Status = 'pending' | 'success' | 'error';

const SUCCESS_MESSAGES: Record<InvitationAction, string> = {
  accept: 'Pozvánka bola prijatá. Tešíme sa na teba na zápase!',
  decline: 'Pozvánka bola odmietnutá.',
};

/**
 * Reads the action and token from the URL hash (#action=accept&token=... or #action=decline&token=...).
 * The hash is used because browsers do not send it to the server, so the token stays out of access logs.
 */
function parseHash(hash: string): { action: InvitationAction | null; token: string | null } {
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const action = params.get('action');
  const token = params.get('token');

  return {
    action: action === 'accept' || action === 'decline' ? action : null,
    token: token !== null && token.length > 0 ? token : null,
  };
}

interface Props {
  eventId: string;
  onResolved: () => void;
}

/**
 * Accepts or declines an invitation, based on the action in the URL hash, and calls onResolved when it succeeds.
 */
export default function Action({ eventId, onResolved }: Props) {
  const location = useLocation();
  const navigate = useNavigate();
  const [, acceptInvitation] = useMutation(AcceptMutation);
  const [, declineInvitation] = useMutation(DeclineMutation);

  // Read only once: the hash is removed from the URL right after
  const [{ action, token }] = useState(() => parseHash(location.hash));
  const [status, setStatus] = useState<Status>(action && token ? 'pending' : 'error');
  const [error, setError] = useState<string | null>(
    action && token ? null : 'Odkaz na pozvánku je neplatný. Skontroluj, či si ho skopíroval(a) celý.'
  );
  // Effects run twice in development (StrictMode), but the token must be used only once
  const hasStarted = useRef(false);

  useEffect(() => {
    if (hasStarted.current || action === null || token === null) {
      return;
    }
    hasStarted.current = true;

    // Remove the token from the address bar and history, so it is not shared or bookmarked by accident
    navigate({ pathname: location.pathname, search: location.search, hash: '' }, { replace: true });

    const run = async () => {
      const input = { eventId, token };
      const result = action === 'accept' ? await acceptInvitation({ input }) : await declineInvitation({ input });

      if (result.error) {
        logger.error('Error responding to invitation', { action, error: result.error });
        setError(
          result.error.graphQLErrors[0]?.message ||
            'Nepodarilo sa spracovať pozvánku. Odkaz už mohol byť použitý alebo jeho platnosť vypršala.'
        );
        setStatus('error');
        return;
      }

      setStatus('success');
      onResolved();
    };

    run();
  }, []);

  if (status === 'pending') {
    return (
      <div className="flex items-center justify-center gap-2 my-8">
        <Spinner size="sm" />
        <span>{action === 'decline' ? 'Odmietam pozvánku...' : 'Prijímam pozvánku...'}</span>
      </div>
    );
  }

  return (
    <Alert status={status === 'success' ? 'success' : 'danger'} className="my-4">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{status === 'success' && action ? SUCCESS_MESSAGES[action] : error}</Alert.Title>
      </Alert.Content>
    </Alert>
  );
}
