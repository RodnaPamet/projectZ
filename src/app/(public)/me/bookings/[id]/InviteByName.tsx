'use client';

import { useTranslations } from 'next-intl';
import { useDeferredValue, useEffect, useState } from 'react';

import type { PlayerCardDto as PlayerCard } from '@/app/api/v1/_lib/messaging';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { InitialsAvatar } from '@/components/ui/initials-avatar';
import { Input } from '@/components/ui/input';
import { Caption, Heading } from '@/components/ui/typography';
import { KEYS } from '@/lib/data/keys';
import { useV1SWR } from '@/lib/data/use-v1-swr';

/** The fewest characters the server searches on. */
const MIN = 2;
const SETTLE_MS = 300;

/**
 * «Търси по име» in the players sheet (#743, owner 2026-12-06): somebody the
 * booker knows (circle, played with) is added at once; anybody else is
 * invited, and their place held until they answer.
 */
export function InviteByName({
  knows,
  disabled,
  add,
  invite,
}: {
  /** In the circle or played with: added at once. */
  knows: (userId: string) => boolean;
  disabled: boolean;
  add: (userId: string) => void;
  invite: (userId: string) => void;
}) {
  const t = useTranslations('myBookings.players');
  const td = useTranslations('myBookings.detail');
  const [q, setQ] = useState('');
  const [settled, setSettled] = useState('');
  const deferred = useDeferredValue(q);

  useEffect(() => {
    const id = window.setTimeout(() => setSettled(deferred.trim()), SETTLE_MS);
    return () => window.clearTimeout(id);
  }, [deferred]);

  const key = settled.length >= MIN ? KEYS.players(settled) : null;
  const { data } = useV1SWR<PlayerCard[]>(key, { revalidateOnFocus: false });

  return (
    <section className="gap-tight flex flex-col" aria-labelledby="invite-search">
      <Heading level={3} tone="muted" className="text-sm" id="invite-search">
        {t('searchTitle')}
      </Heading>
      <Input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t('searchPlaceholder')}
        aria-label={t('searchPlaceholder')}
        autoComplete="off"
        maxLength={80}
        data-testid="invite-search-input"
      />
      <Caption>{t('inviteNote')}</Caption>
      {data && data.length > 0 ? (
        <Card elevation="flat" density="none">
          <ul className="divide-border-subtle divide-y" data-testid="invite-search-results">
            {data.map((p) => {
              const name = p.name ?? td('unnamed');
              const known = knows(p.userId);
              return (
                <li key={p.userId} className="flex min-h-14 items-center gap-3 px-4 py-2">
                  <InitialsAvatar value={name} imageUrl={p.avatarUrl} />
                  <span className="text-content-default min-w-0 flex-1 truncate text-sm">
                    {name}
                  </span>
                  {/* Inviting somebody already invited answers the same invitation. */}
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="shrink-0"
                    disabled={disabled}
                    onClick={() => (known ? add(p.userId) : invite(p.userId))}
                    data-testid={known ? 'invite-search-add' : 'invite-search-invite'}
                  >
                    {known ? t('add') : t('inviteOne')}
                  </Button>
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}
    </section>
  );
}
