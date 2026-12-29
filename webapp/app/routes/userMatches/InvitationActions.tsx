import { useState } from 'react';
import { useMutation } from 'urql';
import { useTranslation } from 'react-i18next';
import { Button } from '@heroui/react';
import { AcceptInvitationMutation, DeclineInvitationMutation } from '../../api/invitation';
import logger from '../../logger';

interface Props {
  eventId: string;
}

/**
 * Buttons to answer the signed-in user's own invitation. The lists are reloaded by urql after the mutation.
 */
export default function InvitationActions({ eventId }: Props) {
  const { t } = useTranslation('', { keyPrefix: 'userMatches' });
  const [{ fetching: isAccepting }, acceptInvitation] = useMutation(AcceptInvitationMutation);
  const [{ fetching: isDeclining }, declineInvitation] = useMutation(DeclineInvitationMutation);
  const [error, setError] = useState<string | null>(null);
  const isPending = isAccepting || isDeclining;

  const handleAnswer = async (answer: typeof acceptInvitation) => {
    setError(null);

    const result = await answer({ input: { eventId } });

    if (result.error) {
      logger.error('Unable to answer the invitation!', { error: result.error });
      setError(result.error.graphQLErrors[0]?.message || t('answerError'));
    }
  };

  return (
    <div>
      <div className="flex gap-2">
        <Button size="sm" isPending={isAccepting} isDisabled={isPending} onPress={() => handleAnswer(acceptInvitation)}>
          {t('accept')}
        </Button>
        <Button
          size="sm"
          variant="tertiary"
          isPending={isDeclining}
          isDisabled={isPending}
          onPress={() => handleAnswer(declineInvitation)}
        >
          {t('decline')}
        </Button>
      </div>
      {error !== null ? (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
