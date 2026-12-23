'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import type { PlayerCardDto as PlayerCard } from '@/app/api/v1/_lib/messaging';
import { CircleButton } from '@/components/circle/CircleButton';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { InitialsAvatar } from '@/components/ui/initials-avatar';
import { StatusBadge } from '@/components/ui/status-badge';
import { Caption, Heading } from '@/components/ui/typography';
import { useLevelLabel } from '@/components/profile/use-level-label';
import { V1 } from '@/lib/data/keys';
import { useViewerId } from '@/lib/data/provider';
import { useV1Mutation } from '@/lib/data/use-v1-mutation';
import type { ReportReason } from '@/lib/messaging/report';

import { ReportDialog } from './ReportDialog';
import { StartConversationButton } from './StartConversationButton';

/**
 * A player's public card (#375): the name, the picture, and the sports they
 * play with the level they gave each — and nothing else. Never an email, a
 * phone or a booking: the API does not send them, and this has no place for
 * them. "Пиши" opens the conversation, and the circle button (#743) where the
 * caller stands with them in «Близък кръг».
 *
 * «Сигнал за снимката» (#668) while the player shows a picture: whoever is
 * shown the card may report it (`POST /players/{id}/avatar/report`, the same
 * rule as the card's), never on one's own card.
 */
export function PlayerCardView({ card }: { card: PlayerCard }) {
  const t = useTranslations('messaging.card');
  const tConversation = useTranslations('messaging.conversation');
  const tSports = useTranslations('sports');
  const levelLabel = useLevelLabel();
  const viewerId = useViewerId();
  const name = card.name ?? t('unnamed');
  // A fresh dialog for each opening, so nothing from the last report lingers.
  const [reportKey, setReportKey] = useState<number | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const report = useV1Mutation<{ reason: ReportReason; details: string }>({
    url: () => V1.reportPlayerAvatar(card.userId),
    body: ({ reason, details }) => (details ? { reason, details } : { reason }),
    revalidate: false,
  });
  const reportablePicture = card.avatarUrl !== null && card.userId !== viewerId;

  return (
    <Card elevation="flat" className="gap-default flex flex-col" data-testid="player-card">
      <div className="flex items-center gap-3">
        <InitialsAvatar value={name} imageUrl={card.avatarUrl} size="lg" />
        <Heading level={2} className="min-w-0 truncate text-lg">
          {name}
        </Heading>
      </div>
      {card.sports.length > 0 ? (
        <ul className="flex flex-wrap gap-2" aria-label={t('sports')}>
          {card.sports.map((s) => (
            <li key={s.sport}>
              <StatusBadge variant="neutral" icon={null}>
                {tSports(s.sport as never)} · {levelLabel(s)}
              </StatusBadge>
            </li>
          ))}
        </ul>
      ) : (
        <Caption>{t('noSports')}</Caption>
      )}
      <StartConversationButton
        to={{ playerId: card.userId }}
        variant="primary"
        className="self-start"
        testId="player-card-write"
      />
      <CircleButton userId={card.userId} />
      {reportablePicture ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() => {
            setReportKey((k) => (k ?? 0) + 1);
            setReportOpen(true);
          }}
          data-testid="player-card-report-picture"
        >
          {tConversation('reportPicture')}
        </Button>
      ) : null}
      {reportKey !== null ? (
        <ReportDialog
          key={reportKey}
          open={reportOpen}
          setOpen={setReportOpen}
          subject="picture"
          onSubmit={(r) => report.trigger(r)}
        />
      ) : null}
    </Card>
  );
}
