import { useTranslation } from 'react-i18next';
import { Alert, TextField, Label, Input } from '@heroui/react';
import { useQuery } from 'urql';
import NameForm from '../../components/NameForm';
import { MeQuery, hasName } from '../../api/user';
import type { Me } from '../../api/user';

const Detail = () => {
  const { t } = useTranslation('', { keyPrefix: 'profile.detail' });
  const [{ data }] = useQuery<{ me: Me }>({ query: MeQuery, requestPolicy: 'cache-and-network' });

  if (!data) {
    return (
      <Alert status="danger">
        <Alert.Content>
          <Alert.Title>{t('error')}</Alert.Title>
        </Alert.Content>
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      <TextField name="email" value={data.me.email} type="text" isReadOnly>
        <Label>{t('email')}</Label>
        <Input />
      </TextField>

      <NameForm key={data.me.id} defaultName={hasName(data.me) ? data.me.name : ''} />
    </div>
  );
};

export default Detail;
