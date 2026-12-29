import { Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router';
import { Spinner, linkVariants } from '@heroui/react';
import MatchesPage from './MatchesPage';
import type { MatchesFilter } from './MatchesPage';
import useAuth from '../../hooks/useAuth';
import { ROUTES } from '../../constants';

const FILTERS: MatchesFilter[] = ['INVITED', 'OWNED', 'JOINED'];

const List = () => {
  const { t } = useTranslation('', { keyPrefix: 'userMatches' });
  const { user, hasInitialized } = useAuth();

  if (!hasInitialized) {
    return <Spinner />;
  }

  return (
    <div className="mx-auto max-w-2xl space-y-10 px-2">
      <h1 className="text-3xl font-bold text-center">{t('title')}</h1>

      {user === null ? (
        <p className="text-center">
          <RouterLink to={`/${ROUTES.sk.prefix}${ROUTES.sk.signIn}`} className={linkVariants().base()}>
            {t('signIn')}
          </RouterLink>
        </p>
      ) : (
        FILTERS.map((filter) => (
          <section key={filter} className="space-y-3">
            <h2 className="text-xl font-semibold">{t(`sections.${filter}`)}</h2>
            <Suspense fallback={<Spinner size="sm" />}>
              <MatchesPage filter={filter} />
            </Suspense>
          </section>
        ))
      )}
    </div>
  );
};

export default List;
