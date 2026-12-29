import { useActionState } from 'react';
import { Form, TextField, Label, Input, FieldError, Button, Spinner, Alert } from '@heroui/react';
import { useTranslation } from 'react-i18next';
import { signInFormSchema } from './formValidation';
import { getErrorKey } from './errors';
import logger from '../../logger';

interface Props {
  defaultEmail: string;
  onSubmit: (email: string) => Promise<void>;
}

interface State {
  email: string;
  error: string | null;
}

export default function SignInForm({ defaultEmail, onSubmit }: Props) {
  const { t } = useTranslation('', { keyPrefix: 'signIn' });

  const handleSubmit = async (_: State, formData: FormData): Promise<State> => {
    const email = (formData.get('email') as string).trim().toLowerCase();

    if (!signInFormSchema.safeParse({ email }).success) {
      return { email, error: t('errors.invalidEmail') };
    }

    try {
      await onSubmit(email);
    } catch (error) {
      logger.error('Unable to send the sign-in code!', { error });

      const key = getErrorKey(error);

      return { email, error: t(`errors.${key === 'tooManyAttempts' ? key : 'sendFailed'}`) };
    }

    return { email, error: null };
  };

  const [state, formAction, isPending] = useActionState(handleSubmit, { email: defaultEmail, error: null });

  return (
    <Form action={formAction} className="space-y-6">
      <TextField isRequired name="email" defaultValue={state.email} type="email" autoComplete="email">
        <Label>{t('form.email')}</Label>
        <Input placeholder={t('form.emailPlaceholder')} />
        <FieldError>{t('errors.invalidEmail')}</FieldError>
      </TextField>

      {state.error !== null ? (
        <Alert status="danger">
          <Alert.Content>
            <Alert.Title>{state.error}</Alert.Title>
          </Alert.Content>
        </Alert>
      ) : null}

      <Button type="submit" fullWidth={true} isPending={isPending}>
        {({ isPending }) => (
          <>
            {isPending ? <Spinner color="current" size="sm" /> : null}
            {t('form.button')}
          </>
        )}
      </Button>

      <p className="text-center text-sm/6 text-gray-500">{t('form.newAccount')}</p>
    </Form>
  );
}
