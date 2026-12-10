'use client';

import { useTranslations } from 'next-intl';
import { useId, useState, type Dispatch, type SetStateAction } from 'react';

import type { PitchMarker } from '@/components/lineup/pitch-marker';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Switch } from '@/components/ui/switch';
import { Caption } from '@/components/ui/typography';

/**
 * The host's dialog for one player on the lineup (#750): the shirt number,
 * the captain's mark, moving them to another place, or freeing this one.
 */
export function LineupSlotDialog({
  marker,
  open,
  setOpen,
  busy,
  onSave,
  onMove,
  onFree,
}: {
  marker: PitchMarker;
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  busy: boolean;
  onSave: (change: { number?: number; captain?: boolean }) => void;
  onMove: () => void;
  onFree: () => void;
}) {
  const t = useTranslations('lineup');
  const ids = useId();
  const [number, setNumber] = useState(marker.number?.toString() ?? '');
  const [captain, setCaptain] = useState(marker.captain);

  function save() {
    const typed = Number.parseInt(number, 10);
    const next = Number.isInteger(typed) && typed >= 1 && typed <= 99 ? typed : 0;
    onSave({
      ...(next !== (marker.number ?? 0) ? { number: next } : {}),
      ...(captain !== marker.captain ? { captain } : {}),
    });
    setOpen(false);
  }

  return (
    <Modal showModal={open} setShowModal={setOpen} size="sm" title={marker.name ?? ''}>
      <Modal.Header
        title={marker.name ?? t(`position.long.${marker.code}` as never)}
        description={t(`position.long.${marker.code}` as never)}
      />
      <Modal.Form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Modal.Body className="gap-section grid content-start" data-testid="lineup-slot-dialog">
          <div className="gap-tight grid">
            <Label htmlFor={`${ids}-number`}>{t('slot.number')}</Label>
            <Input
              id={`${ids}-number`}
              inputMode="numeric"
              value={number}
              onChange={(e) => setNumber(e.target.value.replace(/\D/g, '').slice(0, 2))}
              className="w-24"
            />
            <Caption>{t('slot.numberHint')}</Caption>
          </div>
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor={`${ids}-captain`}>{t('slot.captain')}</Label>
            <Switch id={`${ids}-captain`} checked={captain} onCheckedChange={setCaptain} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                onMove();
                setOpen(false);
              }}
            >
              {t('slot.move')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                onFree();
                setOpen(false);
              }}
            >
              {t('slot.free')}
            </Button>
          </div>
        </Modal.Body>
        <Modal.Actions>
          <Button type="submit" loading={busy} data-testid="lineup-slot-save">
            {t('slot.save')}
          </Button>
        </Modal.Actions>
      </Modal.Form>
    </Modal>
  );
}
