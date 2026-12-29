import { useActionState } from 'react';
import { Form, TextField, Label, Input, FieldError, Description, Button, Spinner, Alert } from '@heroui/react';
import { useTranslation } from 'react-i18next';
import { useMutation } from 'urql';
import { UpdateMeMutation } from '../api/user';
import logger from '../logger';

interface Props {
  defaultName?: string;
  onSaved?: () => void;
}

interface State {
  name: string;
  error: string | null;
  isSaved: boolean;
}

export default function NameForm({ defaultName = '', onSaved }: Props) {
  const { t } = useTranslation('', { keyPrefix: 'components.nameForm' });
  const [, updateMe] = useMutation(UpdateMeMutation);

  const onSubmit = async (_: State, formData: FormData): Promise<State> => {
    const name = (formData.get('name') as string).trim();

    if (name.length === 0) {
      return { name, error: t('requiredField'), isSaved: false };
    }

    const result = await updateMe({ input: { name } });

    if (result.error) {
      logger.error('Unable to save the name!', { error: result.error });

      return { name, error: t('error'), isSaved: false };
    }

    onSaved?.();

    return { name, error: null, isSaved: true };
  };

  const [state, formAction, isPending] = useActionState(onSubmit, { name: defaultName, error: null, isSaved: false });

  return (
    <Form action={formAction} className="space-y-6">
      <TextField isRequired name="name" defaultValue={state.name} type="text" autoComplete="name" maxLength={100}>
        <Label>{t('name')}</Label>
        <Input placeholder={t('namePlaceholder')} />
        <Description>{t('description')}</Description>
        <FieldError>{t('requiredField')}</FieldError>
      </TextField>

      {state.error !== null || state.isSaved ? (
        <Alert status={state.error !== null ? 'danger' : 'success'}>
          <Alert.Content>
            <Alert.Title>{state.error ?? t('saved')}</Alert.Title>
          </Alert.Content>
        </Alert>
      ) : null}

      <Button type="submit" fullWidth={true} isPending={isPending}>
        {({ isPending }) => (
          <>
            {isPending ? <Spinner color="current" size="sm" /> : null}
            {t('button')}
          </>
        )}
      </Button>
    </Form>
  );
}
