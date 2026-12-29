import { useState } from 'react';
import type { Route } from './+types/SignIn';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useClient } from 'urql';
import SignInForm from './signIn/form';
import CodeForm from './signIn/codeForm';
import NameForm from '../components/NameForm';
import { getMe, hasName } from '../api/user';
import useAuth from '../hooks/useAuth';
import logger from '../logger';
import { ROUTES } from '../constants';

export function meta({ location }: Route.MetaArgs) {
  const language = location.pathname.split('/')[1];

  switch (language) {
    case 'sk':
    default:
      return [{ title: 'Prihlásiť sa | HramBedminton.sk' }];
  }
}

export function links() {
  return [
    { rel: 'alternate', href: `https://hrambedminton.sk/${ROUTES.sk.prefix}${ROUTES.sk.signIn}`, hrefLang: 'sk' },
  ];
}

type Step = 'email' | 'code' | 'name';

export default function SignIn() {
  const { i18n, t } = useTranslation('', { keyPrefix: 'signIn' });
  const { requestCode, confirmCode } = useAuth();
  const client = useClient();
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');

  const goToProfile = () => {
    const { prefix, profile } = ROUTES[i18n.language as keyof typeof ROUTES];

    navigate(`/${prefix}${profile}`);
  };

  const handleEmailSubmit = async (email: string) => {
    await requestCode(email);

    setEmail(email);
    setStep('code');
  };

  const handleCodeSubmit = async (code: string) => {
    const result = await confirmCode(code);

    if (result === 'signedIn') {
      // The user is signed in already, so a failure here must not look like a wrong code
      const isNameMissing = await getMe(client)
        .then((me) => !hasName(me))
        .catch((error) => {
          logger.error('Unable to load the signed-in user!', { error });

          return false;
        });

      if (isNameMissing) {
        setStep('name');
      } else {
        goToProfile();
      }
    }

    return result;
  };

  return (
    <div className="flex min-h-full flex-col justify-center px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-sm">
        <img src="/favicon.png" alt="HramBedminton.sk" className="mx-auto h-30 w-auto" />
        <h2 className="mt-10 text-center text-2xl/9 font-bold tracking-tight text-gray-900">
          {step === 'name' ? t('nameTitle') : t('title')}
        </h2>
      </div>

      <div className="mt-10 sm:mx-auto sm:w-full sm:max-w-sm">
        {step === 'email' ? <SignInForm defaultEmail={email} onSubmit={handleEmailSubmit} /> : null}
        {step === 'code' ? (
          <CodeForm
            email={email}
            onSubmit={handleCodeSubmit}
            onResend={() => requestCode(email)}
            onChangeEmail={() => setStep('email')}
          />
        ) : null}
        {step === 'name' ? <NameForm onSaved={goToProfile} /> : null}
      </div>
    </div>
  );
}
