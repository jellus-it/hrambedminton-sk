import { Suspense, useState } from 'react';
import type { Route } from './+types/Invitation';
import { useParams } from 'react-router';
import Action from './invitation/Action';
import Detail from './match/Detail';

export function meta({ location }: Route.MetaArgs) {
  const language = location.pathname.split('/')[1];

  return [
    { title: 'HramBedminton.sk' },
    language === 'sk' && {
      name: 'description',
      content: '',
    },
  ];
}

export default function Invitation() {
  const params = useParams();
  const eventId = params.id as string;
  const [isResolved, setIsResolved] = useState(false);

  return (
    <div className="p-4">
      <Action eventId={eventId} onResolved={() => setIsResolved(true)} />

      {isResolved ? (
        <Suspense fallback={<div>Loading...</div>}>
          <Detail id={eventId} />
        </Suspense>
      ) : null}
    </div>
  );
}
