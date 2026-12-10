'use client';

import { useTranslations } from 'next-intl';
import { useId, useState, type Dispatch, type SetStateAction } from 'react';

import type { TeamPlayer } from '@/app-layer/usecases/teams';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Switch } from '@/components/ui/switch';
import { Caption } from '@/components/ui/typography';

/**
 * The owner's dialog for one player of a saved team (#751): the number, the
 * captain's mark, a move (the next tap is the new place), the bench, or off
 * the team.
 */
export function TeamPlayerDialog({
  player,
  open,
  setOpen,
  busy,
  onSave,
  onMove,
  onBench,
  onRemove,
}: {
  player: TeamPlayer;
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  busy: boolean;
  onSave: (change: { number?: number; captain?: boolean }) => void;
  onMove: () => void;
  onBench: () => void;
  onRemove: () => void;
}) {
  const t = useTranslations('teams');
  const tLineup = useTranslations('lineup');
  const ids = useId();
  const [number, setNumber] = useState(player.number?.toString() ?? '');
  const [captain, setCaptain] = useState(player.captain);
  const title = player.name ?? '';
  const after = (fn: () => void) => () => {
    fn();
    setOpen(false);
  };

  function save() {
    const typed = Number.parseInt(number, 10);
    const next = Number.isInteger(typed) && typed >= 1 && typed <= 99 ? typed : 0;
    onSave({
      ...(next !== (player.number ?? 0) ? { number: next } : {}),
      ...(captain !== player.captain ? { captain } : {}),
    });
    setOpen(false);
  }

  return (
    <Modal showModal={open} setShowModal={setOpen} size="sm" title={title}>
      <Modal.Header
        title={title}
        description={player.code ? tLineup(`position.long.${player.code}` as never) : t('bench')}
      />
      <Modal.Form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Modal.Body className="gap-section grid content-start" data-testid="team-player-dialog">
          <div className="gap-tight grid">
            <Label htmlFor={`${ids}-number`}>{tLineup('slot.number')}</Label>
            <Input
              id={`${ids}-number`}
              inputMode="numeric"
              value={number}
              onChange={(e) => setNumber(e.target.value.replace(/\D/g, '').slice(0, 2))}
              className="w-24"
            />
            <Caption>{tLineup('slot.numberHint')}</Caption>
          </div>
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor={`${ids}-captain`}>{tLineup('slot.captain')}</Label>
            <Switch id={`${ids}-captain`} checked={captain} onCheckedChange={setCaptain} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              text={player.index === null ? t('place') : tLineup('slot.move')}
              onClick={after(onMove)}
            />
            {player.index !== null ? (
              <Button
                type="button"
                variant="secondary"
                text={t('toBench')}
                onClick={after(onBench)}
              />
            ) : null}
            {!player.isYou ? (
              <Button type="button" variant="ghost" text={t('remove')} onClick={after(onRemove)} />
            ) : null}
          </div>
        </Modal.Body>
        <Modal.Actions>
          <Button
            type="submit"
            loading={busy}
            text={tLineup('slot.save')}
            data-testid="team-player-save"
          />
        </Modal.Actions>
      </Modal.Form>
    </Modal>
  );
}
