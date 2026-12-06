'use client';

import { useTranslations } from 'next-intl';
import { useDeferredValue, useEffect, useState } from 'react';

import type { PlayerCardDto as PlayerCard } from '@/app/api/v1/_lib/messaging';
import { Button } from '@/components/ui/button';
import { InitialsAvatar } from '@/components/ui/initials-avatar';
import { InlineNotice } from '@/components/ui/inline-notice';
import { Input } from '@/components/ui/input';
import { Caption } from '@/components/ui/typography';
import { KEYS, V1 } from '@/lib/data/keys';
import { useV1Mutation } from '@/lib/data/use-v1-mutation';
import { useV1SWR } from '@/lib/data/use-v1-swr';

import { circleError } from './circle-error';
import type { MyCircleDto } from './types';

/** A result: a profile row's shape, inside the search's own padding. */
const RESULT_ROW = 'flex min-h-14 items-center justify-between gap-3 py-2';

/** The fewest characters the server searches on. */
const MIN = 2;
/** How long typing must pause before the name is looked up. */
const SETTLE_MS = 300;

/**
 * «Добави играч» in «Близък кръг»: a name, then «Покани» on a row, or where
 * the caller already stands with that player.
 */
export function CircleAddSearch({ circle, circleKey }: { circle: MyCircleDto; circleKey: string }) {
  const t = useTranslations('circle');
  const [q, setQ] = useState('');
  const [settled, setSettled] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const deferred = useDeferredValue(q);

  useEffect(() => {
    const id = window.setTimeout(() => setSettled(deferred.trim()), SETTLE_MS);
    return () => window.clearTimeout(id);
  }, [deferred]);

  const key = settled.length >= MIN ? KEYS.players(settled) : null;
  const { data, error } = useV1SWR<PlayerCard[]>(key, { revalidateOnFocus: false });
  const ask = useV1Mutation<string>({
    url: () => V1.circleRequests(),
    body: (userId) => ({ userId }),
    target: { key: circleKey },
  });

  const standing = (userId: string): 'member' | 'sent' | 'incoming' | null => {
    if (circle.members.some((m) => m.userId === userId)) return 'member';
    if (circle.outgoing.some((r) => r.userId === userId)) return 'sent';
    if (circle.incoming.some((r) => r.userId === userId)) return 'incoming';
    return null;
  };

  return (
    <div className="gap-compact flex flex-col px-4 py-3" data-testid="circle-add">
      <Input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t('searchPlaceholder')}
        aria-label={t('searchPlaceholder')}
        autoComplete="off"
        maxLength={80}
        data-testid="circle-search-input"
      />
      {problem ? <InlineNotice variant="error">{problem}</InlineNotice> : null}
      {key === null ? (
        <Caption>{t('searchHint', { min: MIN })}</Caption>
      ) : error ? (
        <InlineNotice variant="error">{t('error.other')}</InlineNotice>
      ) : data && data.length === 0 ? (
        <Caption>{t('searchNone')}</Caption>
      ) : (
        <ul className="divide-border-subtle divide-y" data-testid="circle-search-results">
          {(data ?? []).map((p) => {
            const name = p.name ?? t('unnamed');
            const where = standing(p.userId);
            return (
              <li key={p.userId} className={RESULT_ROW}>
                <span className="flex min-w-0 items-center gap-3">
                  <InitialsAvatar value={name} imageUrl={p.avatarUrl} />
                  <span className="text-content-default min-w-0 truncate text-sm">{name}</span>
                </span>
                {where ? (
                  <Caption className="shrink-0">
                    {where === 'member'
                      ? t('standing.member')
                      : where === 'sent'
                        ? t('standing.sent')
                        : t('standing.incoming')}
                  </Caption>
                ) : (
                  <Button
                    type="button"
                    text={t('ask')}
                    onClick={() => {
                      setProblem(null);
                      ask.trigger(p.userId).catch((e: unknown) => setProblem(circleError(t, e)));
                    }}
                    data-testid="circle-ask"
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
