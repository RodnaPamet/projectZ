'use client';

import { useTranslations } from 'next-intl';
import { useId, useState, type Dispatch, type SetStateAction } from 'react';

import { Button } from '@/components/ui/button';
import type { MyCircleDto } from '@/components/circle/types';
import { InitialsAvatar } from '@/components/ui/initials-avatar';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Caption } from '@/components/ui/typography';
import { KEYS } from '@/lib/data/keys';
import { useV1SWR } from '@/lib/data/use-v1-swr';

/**
 * «Добави играч» to a saved team (#751): somebody from the close circle, who
 * joins the team chat too, or a name typed for somebody not on playerz. On
 * the tapped position, or the bench.
 */
export function TeamAddDialog({
  inTeam,
  position,
  open,
  setOpen,
  onAdd,
}: {
  /** The people already in the team: not offered again. */
  inTeam: Set<string>;
  /** The tapped position's name, or null for the bench. */
  position: string | null;
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  onAdd: (who: { userId: string } | { name: string }) => void;
}) {
  const t = useTranslations('teams');
  const ids = useId();
  const { data } = useV1SWR<MyCircleDto>(KEYS.myCircle());
  const [typed, setTyped] = useState('');
  const offered = (data?.members ?? []).filter((m) => !inTeam.has(m.userId));
  const add = (who: { userId: string } | { name: string }) => {
    onAdd(who);
    setOpen(false);
  };

  return (
    <Modal showModal={open} setShowModal={setOpen} size="sm" title={t('add')}>
      <Modal.Header
        title={t('add')}
        description={position ? t('addTo', { position }) : t('addBench')}
      />
      <Modal.Body className="gap-section grid content-start" data-testid="team-add-dialog">
        <div className="gap-tight grid">
          <Caption>{t('fromCircle')}</Caption>
          {data && offered.length === 0 ? <Caption>{t('noCircle')}</Caption> : null}
          {offered.map((m) => (
            <button
              key={m.userId}
              type="button"
              onClick={() => add({ userId: m.userId })}
              className="hover:bg-bg-muted flex items-center gap-3 rounded-lg px-2 py-2 text-left"
              data-testid="team-add-member"
            >
              <InitialsAvatar value={m.name ?? '?'} imageUrl={m.avatarUrl} />
              <span className="text-content-default text-sm">{m.name}</span>
            </button>
          ))}
        </div>
        <form
          className="gap-tight grid"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed.trim()) add({ name: typed.trim() });
          }}
        >
          <Label htmlFor={`${ids}-typed`}>{t('typed')}</Label>
          <div className="flex gap-2">
            <Input
              id={`${ids}-typed`}
              value={typed}
              maxLength={40}
              onChange={(e) => setTyped(e.target.value)}
              data-testid="team-add-typed"
            />
            <Button
              type="submit"
              variant="secondary"
              disabled={!typed.trim()}
              text={t('typedAdd')}
            />
          </div>
          <Caption>{t('typedHint')}</Caption>
        </form>
      </Modal.Body>
    </Modal>
  );
}
