'use client';

import { useTranslations } from 'next-intl';
import type { Dispatch, SetStateAction } from 'react';

import type { LineupView } from '@/app-layer/usecases/lineup';
import { LineupPitch } from '@/components/lineup/LineupPitch';
import { markersOf, type PitchMarker } from '@/components/lineup/pitch-marker';
import { Modal } from '@/components/ui/modal';
import { Skeleton } from '@/components/ui/skeleton';
import { Caption } from '@/components/ui/typography';
import { KEYS } from '@/lib/data/keys';
import { useV1SWR } from '@/lib/data/use-v1-swr';

/**
 * A football game's lineup in Игри (#750): the positions the host arranged,
 * taken and free (no names unless the viewer plays in it, #668). A player who
 * may ask picks a «?» and asks for that place.
 */
export function GameLineupDialog({
  gameId,
  open,
  setOpen,
  onPick,
}: {
  gameId: string;
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  /** Asking is allowed: a «?» picked opens the ask for it. */
  onPick?: (slot: { slotId: string; code: string }) => void;
}) {
  const t = useTranslations('lineup');
  const { data, error, isLoading } = useV1SWR<LineupView>(KEYS.gameLineup(gameId));

  function tapped(m: PitchMarker) {
    if (m.kind !== 'OPEN' || m.askedByYou || !onPick) return;
    onPick({ slotId: m.key, code: m.code });
  }

  return (
    <Modal showModal={open} setShowModal={setOpen} size="md" title={t('game.title')}>
      <Modal.Header
        title={t('game.title')}
        description={onPick ? t('game.hint') : t('footer.view')}
      />
      <Modal.Body className="gap-default grid content-start" data-testid="game-lineup-dialog">
        {data ? (
          <LineupPitch
            markers={markersOf(data)}
            size={data.format}
            onTap={onPick ? tapped : undefined}
            className="mx-auto max-w-sm"
          />
        ) : error ? (
          <Caption>{t('game.none')}</Caption>
        ) : isLoading ? (
          <Skeleton className="mx-auto aspect-[68/100] w-full max-w-sm rounded-xl" />
        ) : null}
      </Modal.Body>
    </Modal>
  );
}
