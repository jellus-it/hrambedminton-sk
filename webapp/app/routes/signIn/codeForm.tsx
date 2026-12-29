import { useActionState, useState } from 'react';
import { Form, TextField, Label, Input, FieldError, Button, Spinner, Alert } from '@heroui/react';
import { useTranslation } from 'react-i18next';
import { getErrorKey } from './errors';
import logger from '../../logger';

interface Props {
  email: string;
  onSubmit: (code: string) => Promise<'signedIn' | 'newCode'>;
  onResend: () => Promise<void>;
  onChangeEmail: () => void;
}

interface Message {
  status: 'success' | 'danger';
  text: string;
}

export default function CodeForm({ email, onSubmit, onResend, onChangeEmail }: Props) {
  const { t } = useTranslation('', { keyPrefix: 'signIn' });
  const [message, setMessage] = useState<Message | null>(null);
  const [isResending, setIsResending] = useState(false);

  const [, formAction, isPending] = useActionState(async (_: null, formData: FormData): Promise<null> => {
    // Codes copied from the email can contain spaces
    const code = (formData.get('code') as string).replace(/\s/g, '');

    setMessage(null);

    try {
      const result = await onSubmit(code);

      if (result === 'newCode') {
        setMessage({ status: 'success', text: t('code.newCode') });
      }
    } catch (error) {
      logger.error('Unable to confirm the sign-in code!', { error });
      setMessage({ status: 'danger', text: t(`errors.${getErrorKey(error)}`) });
    }

    return null;
  }, null);

  const handleResend = async () => {
    setMessage(null);
    setIsResending(true);

    try {
      await onResend();
      setMessage({ status: 'success', text: t('code.resent') });
    } catch (error) {
      logger.error('Unable to resend the sign-in code!', { error });

      const key = getErrorKey(error);

      setMessage({ status: 'danger', text: t(`errors.${key === 'tooManyAttempts' ? key : 'sendFailed'}`) });
    } finally {
      setIsResending(false);
    }
  };

  return (
    <Form action={formAction} className="space-y-6">
      <p className="text-center text-sm/6 text-gray-500">{t('code.sentTo', { email })}</p>

      {/* No fixed length: Cognito codes for new accounts and for sign-in have a different number of digits */}
      <TextField isRequired autoFocus name="code" type="text" inputMode="numeric" autoComplete="one-time-code">
        <Label>{t('code.code')}</Label>
        <Input placeholder={t('code.codePlaceholder')} />
        <FieldError>{t('code.requiredField')}</FieldError>
      </TextField>

      {message !== null ? (
        <Alert status={message.status}>
          <Alert.Content>
            <Alert.Title>{message.text}</Alert.Title>
          </Alert.Content>
        </Alert>
      ) : null}

      <Button type="submit" fullWidth={true} isPending={isPending} isDisabled={isResending}>
        {({ isPending }) => (
          <>
            {isPending ? <Spinner color="current" size="sm" /> : null}
            {t('code.button')}
          </>
        )}
      </Button>

      <div className="flex justify-between">
        <Button type="button" variant="ghost" size="sm" onPress={onChangeEmail} isDisabled={isPending || isResending}>
          {t('code.changeEmail')}
        </Button>
        <Button type="button" variant="ghost" size="sm" onPress={handleResend} isDisabled={isPending || isResending}>
          {t('code.resend')}
        </Button>
      </div>
    </Form>
  );
}
