'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { PROFILE_ROW, ProfileSection } from '@/components/profile/ProfileSection';
import { Button } from '@/components/ui/button';
import { InitialsAvatar } from '@/components/ui/initials-avatar';
import { InlineNotice } from '@/components/ui/inline-notice';
import { Caption } from '@/components/ui/typography';
import { KEYS, V1 } from '@/lib/data/keys';
import { useV1Mutation } from '@/lib/data/use-v1-mutation';
import { useV1SWR } from '@/lib/data/use-v1-swr';

import { CircleAddSearch } from './CircleAddSearch';
import { circleError } from './circle-error';
import type { MyCircleDto } from './types';

const EMPTY: MyCircleDto = { members: [], incoming: [], outgoing: [] };

/**
 * «Близък кръг» on /me/profile/settings (#743, the phone's «Кръг», owner 2026-12-06):
 * requests to answer, the circle, the requests sent, and a name search to
 * ask somebody. A member is added to a game at once; the phone does that,
 * and the web's players sheet will.
 */
export function CircleSection() {
  const t = useTranslations('circle');
  const key = KEYS.myCircle();
  const { data, error } = useV1SWR<MyCircleDto>(key);
  const circle = data ?? EMPTY;
  const [problem, setProblem] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  const target = { key };
  const accept = useV1Mutation<string>({ url: (id) => V1.circleAccept(id), target });
  const end = useV1Mutation<string>({
    url: (id) => V1.circleRequest(id),
    method: 'DELETE',
    target,
  });
  const remove = useV1Mutation<string>({
    url: (userId) => V1.circleMember(userId),
    method: 'DELETE',
    target,
  });

  const run = (p: Promise<unknown>) => {
    setProblem(null);
    p.catch((e: unknown) => setProblem(circleError(t, e)));
  };

  const row = (person: { name: string | null; avatarUrl: string | null }) => {
    const name = person.name ?? t('unnamed');
    return (
      <span className="flex min-w-0 items-center gap-3">
        <InitialsAvatar value={name} imageUrl={person.avatarUrl} />
        <span className="text-content-default min-w-0 truncate text-sm">{name}</span>
      </span>
    );
  };

  return (
    <ProfileSection title={t('title')} testId="profile-circle">
      <div id="circle" className="scroll-mt-24" />
      {problem ? (
        <div className="px-4 py-2">
          <InlineNotice variant="error">{problem}</InlineNotice>
        </div>
      ) : null}
      {error && !data ? (
        <div className={PROFILE_ROW}>
          <span className="text-content-muted text-sm">{t('failed')}</span>
        </div>
      ) : null}

      {circle.incoming.map((r) => (
        <div key={r.requestId} className={PROFILE_ROW} data-testid="circle-incoming">
          {row(r)}
          <span className="flex shrink-0 gap-2">
            <Button
              type="button"
              text={t('accept')}
              onClick={() => run(accept.trigger(r.requestId))}
              data-testid="circle-accept"
            />
            <Button
              type="button"
              variant="secondary"
              text={t('decline')}
              onClick={() => run(end.trigger(r.requestId))}
            />
          </span>
        </div>
      ))}

      {circle.members.map((m) => (
        <div key={m.userId} className={PROFILE_ROW} data-testid="circle-member">
          {row(m)}
          {removing === m.userId ? (
            <span className="flex shrink-0 gap-2">
              <Button
                type="button"
                variant="destructive"
                text={t('removeConfirm')}
                onClick={() => {
                  setRemoving(null);
                  run(remove.trigger(m.userId));
                }}
              />
              <Button
                type="button"
                variant="ghost"
                text={t('keep')}
                onClick={() => setRemoving(null)}
              />
            </span>
          ) : (
            <Button
              type="button"
              variant="ghost"
              text={t('remove')}
              onClick={() => setRemoving(m.userId)}
            />
          )}
        </div>
      ))}

      {circle.outgoing.map((r) => (
        <div key={r.requestId} className={PROFILE_ROW} data-testid="circle-outgoing">
          <span className="flex min-w-0 flex-col">
            {row(r)}
            <Caption className="ml-12">{t('sent')}</Caption>
          </span>
          <Button
            type="button"
            variant="secondary"
            text={t('cancel')}
            onClick={() => run(end.trigger(r.requestId))}
          />
        </div>
      ))}

      {data && circle.members.length === 0 && circle.incoming.length === 0 ? (
        <div className="px-4 py-3">
          <Caption>{t('emptyHint')}</Caption>
        </div>
      ) : null}

      <CircleAddSearch circle={circle} circleKey={key} />
    </ProfileSection>
  );
}
