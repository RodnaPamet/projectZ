'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { InlineNotice } from '@/components/ui/inline-notice';
import { KEYS, V1 } from '@/lib/data/keys';
import { useV1Mutation } from '@/lib/data/use-v1-mutation';
import { useV1SWR } from '@/lib/data/use-v1-swr';

import { circleError } from './circle-error';
import type { CircleStateDto } from './types';

/**
 * The circle on a player's card (#743): «Добави в близък кръг», «Отмени
 * поканата», «Приеми», or «Махни от кръга». The state is the card's own read
 * (`GET /players/{id}` carries `circle`); a search row's card does not.
 */
export function CircleButton({ userId }: { userId: string }) {
  const t = useTranslations('circle');
  const key = KEYS.player(userId);
  const { data } = useV1SWR<{ circle?: CircleStateDto }>(key);
  const [problem, setProblem] = useState<string | null>(null);
  const related = { keys: (k: unknown) => k === KEYS.myCircle() };
  const target = { key };

  const ask = useV1Mutation<void>({
    url: () => V1.circleRequests(),
    body: () => ({ userId }),
    target,
    related,
  });
  const accept = useV1Mutation<string>({ url: (id) => V1.circleAccept(id), target, related });
  const cancel = useV1Mutation<string>({
    url: (id) => V1.circleRequest(id),
    method: 'DELETE',
    target,
    related,
  });
  const remove = useV1Mutation<void>({
    url: () => V1.circleMember(userId),
    method: 'DELETE',
    target,
    related,
  });

  const state = data?.circle;
  if (!state) return null;
  const run = (p: Promise<unknown>) => {
    setProblem(null);
    p.catch((e: unknown) => setProblem(circleError(t, e)));
  };

  return (
    <div className="gap-compact flex flex-col" data-testid="player-card-circle">
      {state.state === 'NONE' ? (
        <Button
          type="button"
          variant="secondary"
          text={t('ask')}
          onClick={() => run(ask.trigger())}
        />
      ) : state.state === 'INCOMING' ? (
        <Button
          type="button"
          text={t('accept')}
          onClick={() => run(accept.trigger(state.requestId))}
        />
      ) : state.state === 'REQUESTED' ? (
        <Button
          type="button"
          variant="secondary"
          text={t('cancelRequest')}
          onClick={() => run(cancel.trigger(state.requestId))}
        />
      ) : (
        <Button
          type="button"
          variant="ghost"
          text={t('removeFromCircle')}
          onClick={() => run(remove.trigger())}
        />
      )}
      {problem ? <InlineNotice variant="error">{problem}</InlineNotice> : null}
    </div>
  );
}
