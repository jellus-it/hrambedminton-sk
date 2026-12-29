import { Suspense, useState } from 'react';
import { useQuery } from 'urql';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, generatePath } from 'react-router';
import { Button, Spinner, linkVariants } from '@heroui/react';
import InvitationActions from './InvitationActions';
import { ROUTES } from '../../constants';
import { formatDate } from '../../utils/functions';

export type MatchesFilter = 'OWNED' | 'JOINED' | 'INVITED';

const PAGE_SIZE = 10;

const UserMatchesQuery = `
  query UserMatches($filter: UserEventsFilter!, $first: Int, $after: String) {
    me {
      id
      events(filter: $filter, first: $first, after: $after) {
        edges {
          node {
            id
            name
            date
            time
            place
            court
          }
        }
        pageInfo {
          hasNextPage
          endCursor
        }
      }
    }
  }
`;

interface UserMatchesData {
  me: {
    events: {
      edges: { node: Pick<Event, 'id' | 'name' | 'date' | 'time'> & { place: string; court: string } }[];
      pageInfo: { hasNextPage: boolean; endCursor: string | null };
    };
  };
}

// Reload after an invitation is answered (Player) or a match is created (Event), also when the list was empty.
// Outside the component, because a new object would run the query again.
const QUERY_CONTEXT = { additionalTypenames: ['Player', 'Event'] };

interface Props {
  filter: MatchesFilter;
  after?: string | null;
}

/**
 * One page of the user's upcoming matches. The next page is rendered by the same component below it.
 */
export default function MatchesPage({ filter, after = null }: Props) {
  const { t } = useTranslation('', { keyPrefix: 'userMatches' });
  const [isNextVisible, setIsNextVisible] = useState(false);
  const [{ data, error }] = useQuery<UserMatchesData>({
    query: UserMatchesQuery,
    variables: { filter, first: PAGE_SIZE, after },
    context: QUERY_CONTEXT,
  });

  if (error || !data) {
    return (
      <p role="alert" className="text-danger">
        {t('loadError')}
      </p>
    );
  }

  const { edges, pageInfo } = data.me.events;

  if (edges.length === 0) {
    return after === null ? <p className="text-gray-500">{t(`empty.${filter}`)}</p> : null;
  }

  return (
    <>
      <ul className="divide-y divide-separator">
        {edges.map(({ node }) => (
          <li key={node.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div>
              <RouterLink
                to={generatePath(`/${ROUTES.sk.prefix}${ROUTES.sk.match}`, { id: node.id })}
                className={`${linkVariants().base()} font-medium`}
              >
                {node.name}
              </RouterLink>
              <p className="text-sm text-gray-500">
                {formatDate(`${node.date}T${node.time}`, 'dd. MM. YYYY HH:mm')} · {node.place}, {node.court}
              </p>
            </div>
            {filter === 'INVITED' ? <InvitationActions eventId={node.id} /> : null}
          </li>
        ))}
      </ul>

      {pageInfo.hasNextPage && !isNextVisible ? (
        <Button variant="tertiary" size="sm" onPress={() => setIsNextVisible(true)}>
          {t('loadMore')}
        </Button>
      ) : null}
      {pageInfo.hasNextPage && isNextVisible ? (
        <Suspense fallback={<Spinner size="sm" />}>
          <MatchesPage filter={filter} after={pageInfo.endCursor} />
        </Suspense>
      ) : null}
    </>
  );
}
