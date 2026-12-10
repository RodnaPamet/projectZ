'use client';

import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import type { LineupView } from '@/app-layer/usecases/lineup';
import { LineupPitch } from '@/components/lineup/LineupPitch';
import { markersOf, type PitchMarker } from '@/components/lineup/pitch-marker';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { InlineNotice } from '@/components/ui/inline-notice';
import { ToggleGroup } from '@/components/ui/toggle-group';
import { Caption, Heading } from '@/components/ui/typography';
import { ApiClientError } from '@/lib/data/errors';
import { KEYS, V1 } from '@/lib/data/keys';
import { useV1Mutation } from '@/lib/data/use-v1-mutation';
import { useV1SWR } from '@/lib/data/use-v1-swr';

const LineupSlotDialog = dynamic(() =>
  import('./LineupSlotDialog').then((m) => m.LineupSlotDialog),
);

interface LineupState {
  football: boolean;
  formats: number[];
  lineup: LineupView | null;
}

type LineupError = 'tooLarge' | 'slotTaken' | 'notOnBooking' | 'closed' | 'other';

function errorKey(e: unknown): LineupError {
  const code = e instanceof ApiClientError ? e.code : '';
  if (code === 'LINEUP_FORMAT_TOO_LARGE') return 'tooLarge';
  if (code === 'LINEUP_SLOT_UNAVAILABLE') return 'slotTaken';
  if (code === 'PLAYER_NOT_FOUND') return 'notOnBooking';
  if (code === 'BOOKING_PLAYERS_CLOSED') return 'closed';
  return 'other';
}

/**
 * A football booking's lineup on its page (#750, owner 2026-12-10): the size
 * first, then both halves on one pitch, the people on the booking in their
 * places and «?» where a player is still wanted. The booker sets the size, a
 * formation per side and the kits, and taps a player for the number, the
 * captain, a move or freeing the place; anybody else on the booking sees it.
 */
export function BookingLineup({ bookingId, isBooker }: { bookingId: string; isBooker: boolean }) {
  const t = useTranslations('lineup');
  const [editing, setEditing] = useState<PitchMarker | null>(null);
  const [moving, setMoving] = useState<PitchMarker | null>(null);
  const [freePlace, setFreePlace] = useState(false);
  const [error, setError] = useState<LineupError | null>(null);

  const key = KEYS.meBookingLineup(bookingId);
  const { data, mutate } = useV1SWR<LineupState>(key);
  const save = useV1Mutation<Record<string, unknown>, LineupView>({
    url: () => V1.bookingLineup(bookingId),
    method: 'PUT',
    body: (b) => b,
  });
  const slot = useV1Mutation<{ slotId: string; body: Record<string, unknown> }, LineupView>({
    url: ({ slotId }) => V1.bookingLineupSlot(bookingId, slotId),
    method: 'PATCH',
    body: ({ body }) => body,
  });

  if (!data?.football) return null;
  const l = data.lineup;
  const canEdit = isBooker && (l?.canEdit ?? true);
  if (!l && !canEdit) return null;

  async function run(call: () => Promise<LineupView | undefined>) {
    setError(null);
    try {
      const next = await call();
      if (next && data) void mutate({ ...data, lineup: next }, { revalidate: false });
    } catch (e) {
      setError(errorKey(e));
      void mutate();
    }
  }
  const put = (change: Record<string, unknown>) =>
    void run(() =>
      save.trigger({
        format: l?.format,
        formationA: l?.formationA,
        formationB: l?.formationB,
        kitA: l?.kitA,
        kitB: l?.kitB,
        ...change,
      }),
    );
  const patch = (slotId: string, body: Record<string, unknown>) =>
    void run(() => slot.trigger({ slotId, body }));

  function tapped(m: PitchMarker) {
    setFreePlace(false);
    if (moving) {
      const userId = l?.markers.find((x) => x.slotId === moving.key)?.person?.userId;
      setMoving(null);
      if (userId && m.key !== moving.key) patch(m.key, { userId });
      return;
    }
    if (m.kind === 'PLAYER') setEditing(m);
    else if (m.kind === 'OPEN') setFreePlace(true);
  }

  return (
    <section className="gap-tight flex flex-col" aria-labelledby="booking-lineup">
      <Heading level={2} tone="muted" className="text-sm" id="booking-lineup">
        {t('heading')}
      </Heading>
      <Card elevation="flat" className="gap-default flex flex-col" data-testid="booking-lineup">
        {!l ? (
          <div className="gap-tight flex flex-col">
            <p className="text-content-default text-sm font-semibold">{t('size.title')}</p>
            <Caption>{t('size.hint')}</Caption>
            <div className="flex flex-wrap gap-2">
              {data.formats.map((n) => (
                <Button
                  key={n}
                  type="button"
                  variant="secondary"
                  loading={save.isMutating}
                  onClick={() => put({ format: n })}
                  data-testid={`lineup-size-${n}`}
                >
                  {t('size.option', { size: n })}
                </Button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {canEdit ? (
              <div className="gap-tight grid" data-testid="lineup-controls">
                <ToggleGroup
                  ariaLabel={t('sizeLabel')}
                  options={l.formats.map((n) => ({
                    value: String(n),
                    label: t('size.option', { size: n }),
                  }))}
                  selected={String(l.format)}
                  selectAction={(v) => put({ format: Number(v) })}
                />
                {(['A', 'B'] as const).map((side) => (
                  <div key={side} className="flex flex-wrap items-center gap-3">
                    <span className="text-content-muted w-20 text-sm">
                      {side === 'A' ? t('formationA') : t('formationB')}
                    </span>
                    <ToggleGroup
                      ariaLabel={side === 'A' ? t('formationA') : t('formationB')}
                      options={(l.formations[l.format] ?? []).map((f) => ({ value: f, label: f }))}
                      selected={side === 'A' ? l.formationA : l.formationB}
                      selectAction={(f) =>
                        put(side === 'A' ? { formationA: f } : { formationB: f })
                      }
                    />
                    <input
                      type="color"
                      aria-label={side === 'A' ? t('kitA') : t('kitB')}
                      value={side === 'A' ? l.kitA : l.kitB}
                      onChange={(e) =>
                        put(side === 'A' ? { kitA: e.target.value } : { kitB: e.target.value })
                      }
                      className="size-8 cursor-pointer rounded-full border-0 bg-transparent"
                    />
                  </div>
                ))}
              </div>
            ) : null}
            {moving ? (
              <InlineNotice variant="info">
                <span className="flex flex-wrap items-center gap-2">
                  {t('moving', { name: moving.name ?? '' })}
                  <Button type="button" variant="ghost" size="sm" onClick={() => setMoving(null)}>
                    {t('cancelMove')}
                  </Button>
                </span>
              </InlineNotice>
            ) : null}
            <LineupPitch
              markers={markersOf(l)}
              size={l.format}
              selected={moving?.key}
              onTap={canEdit ? tapped : undefined}
              className="mx-auto max-w-md"
            />
            {freePlace ? (
              <InlineNotice variant="info" data-testid="lineup-free-place">
                <span className="flex flex-col gap-1">
                  <strong>{t('openSlot.title')}</strong>
                  {t('openSlot.body')}
                </span>
              </InlineNotice>
            ) : null}
            <Caption>
              {!canEdit
                ? t('footer.view')
                : l.open === 0
                  ? t('footer.full')
                  : t('footer.open', { count: l.open })}
            </Caption>
          </>
        )}
      </Card>
      {error ? (
        <InlineNotice variant="error" data-testid="lineup-error">
          {t(`error.${error}`)}
        </InlineNotice>
      ) : null}

      {editing ? (
        <LineupSlotDialog
          marker={editing}
          open={editing !== null}
          setOpen={(v) => {
            if (!v) setEditing(null);
          }}
          busy={slot.isMutating}
          onSave={(change) => {
            if (Object.keys(change).length > 0) patch(editing.key, change);
          }}
          onMove={() => setMoving(editing)}
          onFree={() => patch(editing.key, { free: true })}
        />
      ) : null}
    </section>
  );
}
