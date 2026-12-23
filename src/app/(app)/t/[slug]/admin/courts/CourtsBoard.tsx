'use client';

import { startTransition, useActionState, useOptimistic, useState } from 'react';
import dynamic from 'next/dynamic';
import { useFormatter, useLocale, useTranslations } from 'next-intl';

import { FieldSkeleton } from '@/components/loading/shapes';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { InlineNotice } from '@/components/ui/inline-notice';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusBadge } from '@/components/ui/status-badge';
import { Heading } from '@/components/ui/typography';
import { nounMessage } from '@/lib/sports/noun-list';
import { resourceNoun, resourceNouns, type ResourceNouns } from '@/lib/sports/resource-kinds';

import { archiveCourtAction } from './actions';
import type { CourtFormValues } from './CourtForm';

/**
 * The form and the confirm load when first opened, not with the route.
 *
 * Statically imported, the Combobox (cmdk, the popover and its phone sheet),
 * the Switch and the confirm dialog took the courts route's First Load JS from
 * 294.3 to 315.7 KB gzip (+21.4 KB, 3 more files), measured on the perf
 * harness's build — and the cold phone `calendar → courts` step was 42 ms
 * slower for it, for a form most visits never open. Loaded on demand, the
 * board's own JS is what the route pays for.
 */
const CourtForm = dynamic(() => import('./CourtForm').then((m) => m.CourtForm), {
  // A cold first open waits for the chunk: the form's outline, not an empty card (#325).
  loading: () => <CourtFormSkeleton />,
});
const ConfirmDialog = dynamic(() =>
  import('@/components/ui/confirm-dialog').then((m) => m.ConfirmDialog),
);

/** The court form's outline while its chunk loads: a field, two pairs, the actions. */
function CourtFormSkeleton() {
  return (
    <div className="gap-default grid" aria-hidden="true" data-court-form-loading>
      <FieldSkeleton className="mb-0 sm:max-w-none" />
      <div className="gap-default grid sm:grid-cols-2">
        <FieldSkeleton className="mb-0 sm:max-w-none" />
        <FieldSkeleton className="mb-0 sm:max-w-none" />
      </div>
      <div className="gap-default grid sm:grid-cols-2">
        <FieldSkeleton className="mb-0 sm:max-w-none" />
        <FieldSkeleton className="mb-0 sm:max-w-none" />
      </div>
      <Skeleton className="h-10 w-32 rounded-md" />
    </div>
  );
}

/**
 * The courts screen's interactive half.
 *
 * The page stays a server component — it resolves the tenant, checks the
 * permission and runs the query inside `runInTenantContext`. Only the bits that
 * need state live here, and they receive plain serialisable data.
 *
 * Money is formatted with next-intl's `useFormatter`, not `'€' + toFixed(2)`:
 * Bulgarian writes `24,00 €`, with the symbol trailing and a comma decimal.
 */

export interface CourtRow extends CourtFormValues {
  id: string;
  status: string;
  venueName: string;
  upcomingBookings: number;
}

export function CourtsBoard({
  slug,
  courts,
  venues,
  clubNouns = null,
  clubSports = [],
}: {
  slug: string;
  courts: readonly CourtRow[];
  venues: ReadonlyArray<{ id: string; name: string }>;
  /**
   * What the club offers, for a club with no resource yet (#724): by the
   * sports it is known to offer, or null when nothing says (`clubPlaceNouns`).
   * «Още няма писти» at a karting club, «…места за игра» at an unknown one.
   */
  clubNouns?: ResourceNouns | null;
  /**
   * The sports that club is known to offer (`clubKnownSports`), for its "add"
   * form to open on: a karting club told «Първо добавете писта» gets a form
   * for a track, not a padel court. Empty once it has a resource.
   */
  clubSports?: readonly string[];
}) {
  const t = useTranslations('admin.courts');
  const tNouns = useTranslations('nouns');
  const locale = useLocale();
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  // "Добавяне на писта" at a karting club, "…на корт или игрище" at one with
  // courts and pitches; at a club with none yet, what it offers (#724).
  const nouns =
    courts.length > 0 ? resourceNouns(courts.map((c) => c.resourceType)) : (clubNouns ?? 'court');
  // The notices about having none: neutral only when nothing is known.
  const emptyNouns = courts.length > 0 ? nouns : clubNouns;

  return (
    <div className="gap-default grid">
      <div>
        {adding ? (
          <Card density="compact" elevation="flat" className="bg-bg-default">
            <CourtForm
              slug={slug}
              venues={venues}
              clubSports={clubSports}
              onDone={() => setAdding(false)}
            />
          </Card>
        ) : (
          // A club with no venue has nowhere to put a court, and a form whose
          // only select is empty is a worse explanation than not offering it.
          <Button type="button" onClick={() => setAdding(true)} disabled={venues.length === 0}>
            {nounMessage(t, tNouns, locale, nouns, 'action.add')}
          </Button>
        )}
        {venues.length === 0 && (
          <p className="text-content-muted mt-2 text-sm">
            {nounMessage(t, tNouns, locale, emptyNouns, 'needVenue')}
          </p>
        )}
      </div>

      {courts.length === 0 ? (
        <div data-perf-ready>
          <EmptyState
            title={nounMessage(t, tNouns, locale, emptyNouns, 'empty.title')}
            description={nounMessage(t, tNouns, locale, emptyNouns, 'empty.description')}
          />
        </div>
      ) : (
        // data-perf-ready: the perf harness's READY marker (docs/perf/README.md).
        // Its staff-write journey opens `ul[data-perf-ready] > li:first-child
        // button` and checks it reads "Edit", then reads the name from that
        // card's h2 — so each card stays an <li>, Edit stays its first button,
        // and the name stays its h2.
        <ul data-perf-ready className="gap-compact grid sm:grid-cols-2 lg:grid-cols-3">
          {courts.map((court) => (
            <Card
              as="li"
              key={court.id}
              elevation="flat"
              density="compact"
              className="bg-bg-default"
            >
              {editingId === court.id ? (
                <CourtForm slug={slug} court={court} onDone={() => setEditingId(null)} />
              ) : (
                <CourtCard slug={slug} court={court} onEdit={() => setEditingId(court.id)} />
              )}
            </Card>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * One court, and its archive / reopen.
 *
 * ═══ OPTIMISTIC, AND HONEST ABOUT FAILING ═══
 *
 * The badge and the button flip the moment the owner confirms
 * (`useOptimistic`), instead of after the action's round trip AND the
 * revalidated page payload it carries back. The action still revalidates the
 * path: the payload it returns is the truth, and it lands in the same
 * transition, so the optimistic status is replaced by the real one without a
 * flicker.
 *
 * If the action refuses or throws, the transition ends with the props
 * unchanged, the optimistic status falls back to the real one by itself (that
 * IS the rollback), and the card says the change did not happen. A status that
 * silently snapped back would read as a click that missed.
 *
 * ═══ THE CONFIRMATION SAYS WHAT ARCHIVING DOES NOT DO ═══
 *
 * It changes availability for everyone, but the bookings already on the court
 * survive and stay cancellable through the ordinary path with its ordinary
 * refund policy. An owner archiving a court mid-season would otherwise expect
 * the diary to clear. Asked only when there ARE upcoming bookings — a warning
 * on every archive is a warning nobody reads. A dialog, not `window.confirm`:
 * the browser's own box ignores the theme and the locale's button labels.
 */
function CourtCard({ slug, court, onEdit }: { slug: string; court: CourtRow; onEdit: () => void }) {
  const t = useTranslations('admin.courts');
  const format = useFormatter();
  const [confirming, setConfirming] = useState(false);
  const [asked, setAsked] = useState(false);
  // The failure notice can be closed; the next attempt brings its own (#325).
  const [dismissed, setDismissed] = useState(false);

  const [status, setOptimisticStatus] = useOptimistic(court.status);
  const [failed, setArchived, pending] = useActionState(
    async (_failed: boolean, reopen: boolean): Promise<boolean> => {
      setOptimisticStatus(reopen ? 'ACTIVE' : 'CLOSED');
      try {
        const result = await archiveCourtAction(slug, court.id, reopen);
        return !result.ok;
      } catch {
        return true;
      }
    },
    false,
  );

  const archived = status === 'CLOSED';
  const flip = (reopen: boolean) => {
    setDismissed(false);
    startTransition(() => setArchived(reopen));
  };
  // A karting track is a "писта" and a field an "игрище", and the badge and
  // setting agree with it ("Активна", "Активно").
  const noun = resourceNoun(court.resourceType);

  const money = (cents: number) =>
    format.number(cents / 100, { style: 'currency', currency: 'EUR' });

  return (
    <>
      <div className="gap-compact flex items-start justify-between">
        <div className="min-w-0">
          <Heading level={2} className="text-base font-medium">
            {court.name}
          </Heading>
          <p className="text-content-muted text-sm">{court.venueName}</p>
        </div>
        <StatusBadge
          variant={status === 'ACTIVE' ? 'success' : 'neutral'}
          className="shrink-0"
          data-court-status={status}
        >
          {t((noun === 'court' ? `status.${status}` : `${noun}.status.${status}`) as never)}
        </StatusBadge>
      </div>

      <dl className="text-content-muted mt-compact grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
        <dt>{t('field.setting')}</dt>
        <dd className="text-content-default">
          {court.isIndoor
            ? t(noun === 'court' ? 'setting.indoor' : `${noun}.setting.indoor`)
            : t(noun === 'court' ? 'setting.outdoor' : `${noun}.setting.outdoor`)}
        </dd>
        <dt>{t('field.capacity')}</dt>
        <dd className="text-content-default">{t('capacity', { count: court.capacity })}</dd>
        <dt>{t('field.basePrice')}</dt>
        <dd className="text-content-default">{money(court.basePriceCents)}</dd>
      </dl>

      <div className="mt-compact gap-tight flex">
        <Button type="button" variant="ghost" onClick={onEdit}>
          {t('action.edit')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={pending}
          onClick={() => {
            if (archived) flip(true);
            else if (court.upcomingBookings > 0) {
              setAsked(true);
              setConfirming(true);
            } else flip(false);
          }}
        >
          {archived ? t('action.reopen') : t('action.archive')}
        </Button>
      </div>

      {failed && !pending && !dismissed && (
        <InlineNotice variant="error" className="mt-compact" onDismiss={() => setDismissed(true)}>
          {t(noun === 'court' ? 'archive.failed' : `${noun}.archive.failed`)}
        </InlineNotice>
      )}

      {/* Mounted from the first ask on, never before: a dynamic component
          rendered at all is fetched at once. Kept mounted after, so closing
          plays the dialog's exit rather than vanishing. */}
      {asked && (
        <ConfirmDialog
          showModal={confirming}
          setShowModal={setConfirming}
          tone="warning"
          title={t(noun === 'court' ? 'archive.title' : `${noun}.archive.title`)}
          description={t(noun === 'court' ? 'archive.confirm' : `${noun}.archive.confirm`, {
            count: court.upcomingBookings,
          })}
          confirmLabel={t('action.archive')}
          cancelLabel={t('action.cancel')}
          // Returns nothing, so the dialog closes at once and the card flips
          // under it — awaiting the action here would hold the dialog open for
          // the round trip and spend the optimistic update on a spinner.
          onConfirm={() => flip(false)}
        />
      )}
    </>
  );
}
