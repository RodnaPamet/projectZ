'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { InitialsAvatar } from '@/components/ui/initials-avatar';
import { InlineNotice } from '@/components/ui/inline-notice';
import { Caption, Heading } from '@/components/ui/typography';
import { isApiClientError } from '@/lib/data/errors';
import { KEYS, V1, type InfiniteKey } from '@/lib/data/keys';
import { useV1Mutation } from '@/lib/data/use-v1-mutation';
import { useV1SWR } from '@/lib/data/use-v1-swr';

import { BOOKING_LIST_KEYS } from './MyBookingsList';

/** `GET /api/v1/me/invitations` (#742). */
export interface MyInvitationDto {
  invitationId: string;
  bookingId: string;
  answerBy: string;
  inviter: { name: string | null; avatarUrl: string | null };
  sport: string;
  venueName: string;
  courtName: string;
  startTs: string;
  endTs: string;
  timezone: string;
  capacity: number;
  playersCount: number;
}

/**
 * «Покани за игри» on top of /me/bookings (#743): a host who found the person
 * by name holds a place for them until they answer or the club's cutoff.
 * «Приеми» puts them on the game, which is then one of their bookings.
 */
export function InvitationsSection() {
  const t = useTranslations('myBookings.invitations');
  const tSports = useTranslations('sports');
  const format = useFormatter();
  const key = KEYS.myInvitations();
  const { data } = useV1SWR<MyInvitationDto[]>(key);
  const [problem, setProblem] = useState<string | null>(null);
  const related = {
    infinite: [BOOKING_LIST_KEYS.upcoming as InfiniteKey<unknown>],
  };
  const accept = useV1Mutation<string>({
    url: (id) => V1.invitationAccept(id),
    target: { key },
    related,
  });
  const decline = useV1Mutation<string>({ url: (id) => V1.invitationDecline(id), target: { key } });

  if (!data || data.length === 0) return <div id="invitations" />;

  const answer = (id: string, yes: boolean) => {
    setProblem(null);
    (yes ? accept : decline).trigger(id).catch((e: unknown) => {
      const code = isApiClientError(e) ? e.code : null;
      setProblem(
        code === 'INVITATION_CLOSED' || code === 'INVITATION_NOT_FOUND'
          ? t('error.closed')
          : code === 'PHONE_REQUIRED'
            ? t('error.phone')
            : t('error.other'),
      );
    });
  };
  const when = (iso: string, tz: string) =>
    format.dateTime(new Date(iso), {
      weekday: 'short',
      day: 'numeric',
      month: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: tz,
    });

  return (
    <section
      id="invitations"
      className="gap-tight mb-section flex scroll-mt-24 flex-col"
      data-testid="my-invitations"
    >
      <Heading level={2} tone="muted" className="text-sm">
        {t('title')}
      </Heading>
      {problem ? <InlineNotice variant="error">{problem}</InlineNotice> : null}
      {data.map((i) => {
        const inviter = i.inviter.name ?? t('someone');
        return (
          <Card key={i.invitationId} elevation="flat" className="gap-compact flex flex-col">
            <div className="flex items-center gap-3">
              <InitialsAvatar value={inviter} imageUrl={i.inviter.avatarUrl} />
              <div className="min-w-0">
                <p className="text-content-default truncate text-sm font-medium">
                  {t('from', { name: inviter })}
                </p>
                <Caption>{tSports(i.sport as never)}</Caption>
              </div>
            </div>
            <p className="text-content-default text-sm">
              {when(i.startTs, i.timezone)} · {i.venueName} · {i.courtName}
            </p>
            <Caption>
              {t('players', { count: i.playersCount, capacity: i.capacity })} ·{' '}
              {t('answerBy', { when: when(i.answerBy, i.timezone) })}
            </Caption>
            <div className="flex gap-2">
              <Button
                type="button"
                text={t('accept')}
                loading={accept.isMutating}
                onClick={() => answer(i.invitationId, true)}
                data-testid="invitation-accept"
              />
              <Button
                type="button"
                variant="secondary"
                text={t('decline')}
                onClick={() => answer(i.invitationId, false)}
                data-testid="invitation-decline"
              />
            </div>
          </Card>
        );
      })}
    </section>
  );
}
