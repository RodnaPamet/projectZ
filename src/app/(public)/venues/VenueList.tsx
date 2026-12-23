'use client';

import { List, LocateFixed, Map as MapIcon } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'next-intl';

import type { VenueSummary } from '@/app/api/v1/_lib/dto';
import { CardGridSkeleton } from '@/components/loading/shapes';
import { MobileListAffordances } from '@/components/mobile/MobileListAffordances';
import { RadiusSlider } from '@/components/venues/RadiusSlider';
import { useHere } from '@/components/venues/use-here';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { useSsrFallback } from '@/components/ui/hooks/use-ssr-fallback';
import { InlineNotice } from '@/components/ui/inline-notice';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusBadge } from '@/components/ui/status-badge';
import { ToggleGroup } from '@/components/ui/toggle-group';
import { KEYS, type V1Page } from '@/lib/data/keys';
import { useViewerId } from '@/lib/data/provider';
import { useV1SWR, useV1SWRInfinite } from '@/lib/data/use-v1-swr';
import { FavouriteButton, type FavouriteVenues } from '@/components/venues/FavouriteButton';
import { SportBackdrop, SportBanner } from '@/components/sports/SportBanner';
import { canonicalCity, cityLabel } from '@/lib/geo/cities';
import { sportArt } from '@/lib/sports/art';
import { freeStartChips } from '@/lib/venues/free-starts';
import {
  clampRadiusKm,
  DEFAULT_RADIUS_KM,
  mapPins,
  nearParams,
  RADIUS_STORAGE_KEY,
} from '@/lib/venues/near';

import { FILTER_NAMES, filtersFromParams, type VenueFilters } from './filters';

export type { VenueFilters };

/** What the filters offer: cities with a live venue, sports with a live court (#357). */
export interface VenueFacetOptions {
  cities: string[];
  sports: string[];
}

/** A venue of `GET /venues/near` (#667): the list's card and how far it is. */
export interface NearVenue extends VenueSummary {
  distanceKm: number;
}

/** `GET /api/v1/venues/near`: one capped page, nearest first. */
interface NearVenues {
  venues: NearVenue[];
  radiusKm: number;
  maxResults: number;
}

/** `GET /api/v1/venues/map` (#697): every bookable venue under the filters. */
interface MapVenues {
  venues: VenueSummary[];
  truncated: boolean;
  maxResults: number;
}

/**
 * Which venues the list shows (#697, as the phone's chips): all of them under
 * the filters, those within the slider's reach of the person, or their
 * favourites. One at a time; pressing the one that is on goes back to all.
 */
type Mode = 'all' | 'near' | 'favourites';
/** The same venues as cards or as pins (#697). */
type View = 'list' | 'map';

/** The reach the browser remembers, or the default. Storage may throw: then the default. */
function storedRadius(): number {
  try {
    if (typeof window === 'undefined') return DEFAULT_RADIUS_KM;
    return clampRadiusKm(window.localStorage.getItem(RADIUS_STORAGE_KEY));
  } catch {
    return DEFAULT_RADIUS_KM;
  }
}

/**
 * The map, in a chunk of its own (`ssr: false`): maplibre needs a browser,
 * and the list must not carry it until someone switches the map on.
 */
const ClubsMap = dynamic(() => import('@/components/venues/ClubsMap'), {
  ssr: false,
  loading: () => <Skeleton className="h-[420px] w-full rounded-lg" />,
});

/** The ToggleGroup's "every sport" option. Not a Sport enum value, so never sent. */
const ALL = '__all';

/** How long typing must pause before the search reaches the URL and the API. */
export const SEARCH_DEBOUNCE_MS = 300;

/**
 * Write one filter into the address bar WITHOUT a navigation (#357).
 *
 * The History API, not `router.replace`: Next folds `pushState` and
 * `replaceState` into its router, so `useSearchParams` sees the change and
 * the SWR key below follows it, but nothing re-runs the server page. A filter
 * change is one `GET /api/v1/venues` — the read the native app makes — and
 * not a server render of the whole page. The URL still says what is on screen,
 * so it can be shared, reloaded, or opened in a new tab.
 *
 * A sport or a city is a step back can undo (`push`); each keystroke of a
 * search replaces the last (`replace`), or Back would spell the word out.
 */
/**
 * The clock the free-time chips (#667) read: the server's render time for the
 * first paint, so the server and the hydrating browser drop the same past
 * starts and say «утре» for the same ones; then this device's, at once after
 * mount and each minute, so a start that passes while the page is open goes.
 * Without `renderedAt` (a test mounting the list alone) it starts from here.
 */
function useListClock(renderedAt: number | undefined): number {
  const [now, setNow] = useState(() => renderedAt ?? Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = window.setTimeout(tick, 0);
    const id = window.setInterval(tick, 60_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, []);
  return now;
}

function writeParam(
  name: (typeof FILTER_NAMES)[number],
  value: string | null,
  mode: 'push' | 'replace',
) {
  const next = new URLSearchParams(window.location.search);
  if (value) next.set(name, value);
  else next.delete(name);
  const qs = next.toString();
  const url = qs ? `?${qs}` : window.location.pathname;
  if (mode === 'push') window.history.pushState(null, '', url);
  else window.history.replaceState(null, '', url);
}

/**
 * The venue index on `GET /api/v1/venues`, the endpoint the native app reads.
 *
 * ═══ THE SEED IS PAGE ONE, WHILE THE FILTERS STILL MATCH ═══
 *
 * page.tsx reads page one on the server with the endpoint's own mapper and
 * hands it over as `fallbackData`, so the list paints with the HTML — no
 * skeleton, no second paint — and SWR revalidates it once after paint. On a
 * client navigation back here the cache already holds the list and wins over
 * the seed.
 *
 * The key is built from the URL's own search params, not from the props, and
 * `useSsrFallback` decides whether the seed still describes it: a seed for
 * `?city=Sofia` must never stand in for `?city=Plovdiv`, where it would be
 * the wrong venues with no spinner to say so. `keepPreviousData` (on in
 * use-v1-swr.ts) then keeps the last list on screen while a new filter loads,
 * and the skeleton below is only for a key with nothing at all to show.
 *
 * ═══ THE FILTERS (#357) ═══
 *
 * A search box, the sports as a ToggleGroup (upstream has no filter chips; the
 * ToggleGroup is the accepted stand-in, #362) and the cities as a Combobox.
 * Each writes its URL param (`writeParam`) and the list follows the URL. The
 * choices are the server's `facets`: only what some live venue has.
 *
 * ═══ AN ERROR WITH NOTHING TO SHOW (#335) ═══
 *
 * A filter the server did not render has no seed, so a failed read used to
 * leave the skeleton up for ever. It is an ErrorState with a retry now. A
 * failure with a list already on screen keeps the list (`keepPreviousData`).
 *
 * ═══ TWENTY AT A TIME (#332) ═══
 *
 * `KEYS.venues` is a cursor list read with `useSWRInfinite`. The server seeds
 * page one, the same twenty venues it always rendered, and «Покажи още» asks
 * for the next page by its cursor, as /me/bookings does. Until this, a
 * twenty-first venue was unreachable except by filtering it into view.
 *
 * ═══ EACH CARD LINKS TO ITS VENUE PAGE (#355) ═══
 *
 * `/venues/{publicSlug}`: the venue's public address, unique across clubs
 * (P41). The name is the link and stretches over the card, so the whole card
 * is the target and a screen reader hears one link named after the venue.
 * Default (auto) prefetch, per docs/perf/navigation-policy.md: each card in the
 * viewport fetches the page's `loading.tsx` shell, so a tap paints the
 * skeleton at once. Full prefetch stays pinned to the two links T30 chose.
 * A venue without a public slug (none, after P41's backfill) stays plain text
 * rather than linking to a 404 (#267).
 */
export function VenueList({
  seed,
  initialFilters,
  facets = { cities: [], sports: [] },
  renderedAt,
}: {
  seed: V1Page<VenueSummary>;
  /** The filters the server rendered `seed` for. */
  initialFilters: VenueFilters;
  facets?: VenueFacetOptions;
  /** The server's clock at render, for the free-time chips' first paint. */
  renderedAt?: number;
}) {
  const t = useTranslations('venues');
  const tSportsList = useTranslations('sports');
  const params = useSearchParams();
  const viewerId = useViewerId();
  // «Близо до мен» (#697) or «Любими» (#672) instead of the search.
  const [mode, setMode] = useState<Mode>('all');
  const onlyFavourites = mode === 'favourites';
  const [view, setView] = useState<View>('list');
  const [radiusKm, setRadiusKm] = useState(storedRadius);
  const favourites = useV1SWR<Omit<FavouriteVenues, 'items'> & { items: VenueSummary[] }>(
    viewerId && onlyFavourites ? KEYS.myFavouriteVenues() : null,
  );
  const { here, retry: locateAgain } = useHere(mode === 'near');
  const now = useListClock(renderedAt);

  // Cleaned as the server page cleans them (filters.ts), then joined into one
  // string so the memo below changes only when a VALUE does, not on every new
  // URLSearchParams object.
  const cleaned = filtersFromParams(params);
  const sig = FILTER_NAMES.map((k) => cleaned[k] ?? '').join('\u0000');
  const filters = useMemo(() => {
    const values = sig.split('\u0000');
    const out: Record<string, string> = {};
    FILTER_NAMES.forEach((k, i) => {
      if (values[i]) out[k] = values[i]!;
    });
    return out as VenueFilters;
  }, [sig]);

  // The key function is the list's identity (`unstable_serialize`), so it is
  // rebuilt only when a filter changes.
  const getKey = useMemo(() => KEYS.venues(filters), [filters]);

  const seedFits = useSsrFallback({
    queryKeyFilters: filters as Record<string, string>,
    initialFilters: initialFilters as Record<string, string>,
    serverHadFilters: Object.keys(initialFilters).length > 0,
    hasActive: Object.keys(filters).length > 0,
  });

  const { data, error, mutate, size, setSize, isValidating } = useV1SWRInfinite<VenueSummary>(
    getKey,
    {
      fallbackData: seedFits ? [seed] : undefined,
      keepPreviousData: true,
    },
  );

  // Near me: the venues within the slider's reach, with the same filters
  // (#697). Read once the browser says where the person is.
  const near = useV1SWR<NearVenues>(
    mode === 'near' && here.status === 'found'
      ? KEYS.venuesNear(nearParams(here, radiusKm, filters))
      : null,
  );
  // The map of every bookable venue under the filters, while «Всички» is on
  // the map (#697). Near me and favourites put their own list on the map.
  const everyVenue = useV1SWR<MapVenues>(
    view === 'map' && mode === 'all' ? KEYS.venuesMap(filters) : null,
  );

  const nearMutate = near.mutate;
  const favouritesMutate = favourites.mutate;
  const mapMutate = everyVenue.mutate;
  // Stable, so MobileListAffordances' memo holds across renders (#335). The
  // pull re-reads what is on screen.
  const refresh = useCallback(
    () =>
      mode === 'near'
        ? nearMutate()
        : mode === 'favourites'
          ? favouritesMutate()
          : view === 'map'
            ? mapMutate()
            : mutate(),
    [mode, view, mutate, nearMutate, favouritesMutate, mapMutate],
  );
  const retry = useCallback(() => void mutate(), [mutate]);

  function toggleMode(next: Mode) {
    setMode((now) => (now === next ? 'all' : next));
  }

  function commitRadius(km: number) {
    setRadiusKm(km);
    try {
      window.localStorage.setItem(RADIUS_STORAGE_KEY, String(km));
    } catch {
      // A private window: the reach holds for this visit only.
    }
  }

  /** The venues as cards or as pins, whichever the switch says. */
  const show = (venues: (VenueSummary & { distanceKm?: number })[]) =>
    view === 'map' ? (
      <VenuesOnMap venues={venues} now={now} />
    ) : (
      <ul data-perf-ready className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {venues.map((v) => (
          <VenueCard key={v.id} venue={v} distanceKm={v.distanceKm} now={now} />
        ))}
      </ul>
    );

  const items = data?.flatMap((p) => p.items);
  const nextCursor = data?.[data.length - 1]?.nextCursor ?? null;
  // A page was asked for and has not arrived: in flight, or it failed.
  const loadingMore = !!data && size > data.length;
  const loadMoreFailed = loadingMore && !!error && !isValidating;

  return (
    <>
      <VenueFilterBar filters={filters} facets={facets} />

      {/* The phone's chips (#697): near me, favourites; then list or map. */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant={mode === 'near' ? 'primary' : 'secondary'}
          aria-pressed={mode === 'near'}
          onClick={() => toggleMode('near')}
          icon={<LocateFixed aria-hidden="true" className="size-4" />}
          data-testid="venues-near"
        >
          {t('near.chip')}
        </Button>
        {viewerId && (
          <Button
            type="button"
            variant={onlyFavourites ? 'primary' : 'secondary'}
            aria-pressed={onlyFavourites}
            onClick={() => toggleMode('favourites')}
            data-testid="venues-favourites"
          >
            {t('favourite.filter')}
          </Button>
        )}
        <div className="ml-auto">
          <ToggleGroup
            size="sm"
            ariaLabel={t('view.label')}
            options={[
              {
                value: 'list',
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <List aria-hidden="true" className="size-4" />
                    {t('view.list')}
                  </span>
                ),
              },
              {
                value: 'map',
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <MapIcon aria-hidden="true" className="size-4" />
                    {t('view.map')}
                  </span>
                ),
              },
            ]}
            selected={view}
            selectAction={(v) => setView(v === 'map' ? 'map' : 'list')}
            optionClassName="whitespace-nowrap"
          />
        </div>
      </div>
      {mode === 'near' && <RadiusSlider radiusKm={radiusKm} commitAction={commitRadius} />}

      {/* Pull down to refresh, jump back to the top of a long list. The pull
          re-reads the list through SWR — the same GET a focus would make —
          rather than re-rendering the server component. */}
      <MobileListAffordances onRefresh={refresh} />

      {onlyFavourites ? (
        favourites.data === undefined ? (
          favourites.error ? (
            <div className="mt-8">
              <ErrorState
                title={t('error.title')}
                description={t('error.description')}
                onRetry={() => void favourites.mutate()}
              />
            </div>
          ) : (
            <CardGridSkeleton className="mt-8" count={3} />
          )
        ) : favourites.data.items.length === 0 ? (
          <div className="mt-8" data-perf-ready>
            <EmptyState
              title={t('favourite.emptyTitle')}
              description={t('favourite.emptyDescription')}
            />
          </div>
        ) : (
          <div className="mt-6">{show(favourites.data.items)}</div>
        )
      ) : mode === 'near' ? (
        <NearResults
          here={here.status}
          locateAgain={locateAgain}
          radiusKm={radiusKm}
          data={near.data}
          error={!!near.error}
          retry={() => void near.mutate()}
          show={show}
        />
      ) : items === undefined ? (
        error ? (
          <div className="mt-8">
            <ErrorState
              title={t('error.title')}
              description={t('error.description')}
              onRetry={retry}
            />
          </div>
        ) : (
          <CardGridSkeleton className="mt-8" count={6} />
        )
      ) : (
        <>
          {/* A chosen sport in its banner photo, as the phone (owner 2026-11-13). */}
          {filters.sport && (
            <SportBanner
              sport={filters.sport}
              title={tSportsList(filters.sport as never)}
              className="mt-4"
            />
          )}
          {view === 'map' ? (
            // Every bookable venue under the filters, not the list's pages.
            everyVenue.data === undefined ? (
              everyVenue.error ? (
                <div className="mt-8">
                  <ErrorState
                    title={t('error.title')}
                    description={t('error.description')}
                    onRetry={() => void everyVenue.mutate()}
                  />
                </div>
              ) : (
                <Skeleton className="mt-6 h-[420px] w-full rounded-lg" />
              )
            ) : (
              <>
                <p role="status" className="text-content-muted mt-4 mb-6 text-sm">
                  {t('map.count', { count: mapPins(everyVenue.data.venues).length })}
                </p>
                {mapPins(everyVenue.data.venues).length === 0 ? (
                  <div data-perf-ready>
                    <EmptyState title={t('empty.title')} description={t('empty.description')} />
                  </div>
                ) : (
                  show(everyVenue.data.venues)
                )}
              </>
            )
          ) : (
            <>
              {/* ICU plural, not `venue{s}`. Bulgarian does not form plurals by
              appending a letter, and the count word itself changes — so the
              shape has to come from the catalogue, not from the JSX. */}
              <p role="status" className="text-content-muted mt-4 mb-6 text-sm">
                {nextCursor
                  ? t('countMore', { count: items.length })
                  : t('count', { count: items.length })}
              </p>

              {items.length === 0 ? (
                // data-perf-ready: the perf harness's READY marker (docs/perf/README.md).
                <div data-perf-ready>
                  <EmptyState title={t('empty.title')} description={t('empty.description')} />
                </div>
              ) : (
                show(items)
              )}

              {loadMoreFailed && (
                <InlineNotice variant="error" className="mt-6">
                  {t('loadMoreError')}
                </InlineNotice>
              )}

              {nextCursor && (
                <div className="mt-6 flex justify-center">
                  <Button
                    type="button"
                    variant="secondary"
                    loading={loadingMore && !loadMoreFailed}
                    onClick={() => void setSize(data!.length + 1)}
                    data-testid="venues-load-more"
                  >
                    {t('loadMore')}
                  </Button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}

/**
 * «Близо до мен» (#697): where the browser is first, then the venues within
 * the reach, nearest first, each with its distance. A refused location says
 * where to allow it; any other failure offers to try again.
 */
function NearResults({
  here,
  locateAgain,
  radiusKm,
  data,
  error,
  retry,
  show,
}: {
  here: 'idle' | 'locating' | 'found' | 'denied' | 'failed';
  locateAgain: () => void;
  radiusKm: number;
  data: NearVenues | undefined;
  error: boolean;
  retry: () => void;
  show: (venues: NearVenue[]) => ReactNode;
}) {
  const t = useTranslations('venues');

  if (here === 'denied') {
    return (
      <div className="mt-8" data-perf-ready>
        <EmptyState title={t('near.chip')} description={t('near.denied')} />
      </div>
    );
  }
  if (here === 'failed') {
    return (
      <div className="mt-8">
        <ErrorState
          title={t('near.failedTitle')}
          description={t('near.failed')}
          onRetry={locateAgain}
        />
      </div>
    );
  }
  if (here !== 'found' || data === undefined) {
    if (here === 'found' && error) {
      return (
        <div className="mt-8">
          <ErrorState
            title={t('error.title')}
            description={t('error.description')}
            onRetry={retry}
          />
        </div>
      );
    }
    return (
      <>
        <p role="status" className="text-content-muted mt-4 mb-6 text-sm">
          {here === 'found' ? t('near.loading') : t('near.locating')}
        </p>
        <CardGridSkeleton count={3} />
      </>
    );
  }
  return (
    <>
      <p role="status" className="text-content-muted mt-4 mb-6 text-sm">
        {t('near.count', { count: data.venues.length, km: data.radiusKm })}
      </p>
      {data.venues.length === 0 ? (
        <div data-perf-ready>
          <EmptyState title={t('near.none', { km: radiusKm })} description={t('near.noneHint')} />
        </div>
      ) : (
        show(data.venues)
      )}
    </>
  );
}

/**
 * The venues as pins (#697), as the phone's ClubsMapView: a tapped pin is the
 * chosen club, and its card, under the map, opens its page.
 */
function VenuesOnMap({
  venues,
  now,
}: {
  venues: (VenueSummary & { distanceKm?: number })[];
  now: number;
}) {
  const t = useTranslations('venues.map');
  const pins = useMemo(() => mapPins(venues), [venues]);
  const [chosen, setChosen] = useState<string | null>(null);
  const selected = pins.find((p) => p.id === chosen) ?? null;

  return (
    <div data-perf-ready className="flex flex-col gap-4">
      <ClubsMap
        pins={pins}
        selectedId={selected?.id ?? null}
        selectAction={setChosen}
        label={t('label', { count: pins.length })}
      />
      {selected ? (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-live="polite">
          <VenueCard venue={selected} distanceKm={selected.distanceKm} now={now} />
        </ul>
      ) : (
        <p className="text-content-muted text-center text-sm">{t('hint')}</p>
      )}
    </div>
  );
}

/**
 * The search box, the sports and the city (#357), each bound to its URL param.
 *
 * The search keeps its own draft so typing is not held up by the URL: the
 * draft reaches the URL once typing pauses for SEARCH_DEBOUNCE_MS, or at once
 * on Enter. When the URL's `q` changes under it — Back, or a link — the draft
 * follows, unless it is only the draft's own trailing space the URL trimmed.
 */
function VenueFilterBar({ filters, facets }: { filters: VenueFilters; facets: VenueFacetOptions }) {
  const t = useTranslations('venues.filters');
  const tSports = useTranslations('sports');
  const tCities = useTranslations('cities');

  const urlQ = filters.q ?? '';
  const [draft, setDraft] = useState(urlQ);
  const [seenQ, setSeenQ] = useState(urlQ);
  if (urlQ !== seenQ) {
    // Adjusting state while rendering, React's pattern for "props changed":
    // no effect, so no frame with the stale draft.
    setSeenQ(urlQ);
    if (draft.trim() !== urlQ) setDraft(urlQ);
  }

  useEffect(() => {
    if (draft.trim() === urlQ) return;
    const id = window.setTimeout(
      () => writeParam('q', draft.trim(), 'replace'),
      SEARCH_DEBOUNCE_MS,
    );
    return () => window.clearTimeout(id);
  }, [draft, urlQ]);

  // A sport the URL names that no live venue has is still shown as chosen,
  // so the control says why the list is empty.
  const sports =
    filters.sport && !facets.sports.includes(filters.sport)
      ? [...facets.sports, filters.sport]
      : facets.sports;
  const sportOptions = [
    { value: ALL, label: t('allSports') },
    ...sports.map((s) => ({ value: s, label: tSports(s as never) })),
  ];

  const cityOptions: ComboboxOption[] = facets.cities.map((c) => ({
    value: c,
    label: cityLabel(tCities, c),
  }));
  const cityValue = filters.city ? canonicalCity(filters.city) : null;
  const citySelected = cityValue
    ? (cityOptions.find((o) => o.value.toLowerCase() === cityValue.toLowerCase()) ?? {
        value: cityValue,
        label: cityLabel(tCities, cityValue),
      })
    : null;

  return (
    <form
      role="search"
      aria-label={t('label')}
      className="mt-6 flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        writeParam('q', draft.trim(), 'replace');
      }}
    >
      <Input
        type="search"
        name="q"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        aria-label={t('search')}
        placeholder={t('searchPlaceholder')}
        enterKeyHint="search"
        autoComplete="off"
        size="lg"
      />
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        {sports.length > 0 && (
          // A row of sports can be wider than a phone. It scrolls inside its
          // own strip, bleeding to the screen edge, rather than wrap a
          // segmented control onto two lines or push the page sideways.
          // Inside a signed-in shell it scrolls within the frame's padding:
          // the bleed matched the page's own px-6, which the shell drops.
          <div className="in-shell:mx-0 in-shell:px-0 -mx-6 overflow-x-auto px-6 md:mx-0 md:px-0">
            <ToggleGroup
              size="sm"
              ariaLabel={t('sport')}
              options={sportOptions}
              selected={filters.sport ?? ALL}
              selectAction={(v) => writeParam('sport', v === ALL ? null : v, 'push')}
              optionClassName="whitespace-nowrap"
            />
          </div>
        )}
        {cityOptions.length > 0 && (
          <div className="md:w-56 md:shrink-0">
            <Combobox
              id="venues-city"
              options={cityOptions}
              selected={citySelected}
              setSelected={(o) => writeParam('city', o?.value ?? null, 'push')}
              placeholder={t('allCities')}
              searchPlaceholder={t('citySearch')}
              emptyState={t('cityNone')}
              matchTriggerWidth
              caret
              buttonProps={{
                className: 'w-full',
                'aria-label': citySelected
                  ? `${t('city')}, ${String(citySelected.label)}`
                  : `${t('city')}, ${t('allCities')}`,
              }}
            />
          </div>
        )}
      </div>
    </form>
  );
}

function VenueCard({
  venue: v,
  distanceKm,
  now,
}: {
  venue: VenueSummary;
  distanceKm?: number;
  now: number;
}) {
  const t = useTranslations('venues');
  const tSports = useTranslations('sports');
  const tCities = useTranslations('cities');
  const format = useFormatter();

  return (
    <Card
      as="li"
      elevation="flat"
      density="compact"
      className="bg-bg-default focus-within:ring-ring relative focus-within:ring-2"
    >
      {/* Its first sport in that sport's banner photo (as the phone): the
          list has no club photo to show. Decoration; the sports are named
          below. */}
      {sportArt(v.sports[0]) && (
        <div className="relative -mx-1 -mt-1 mb-3 aspect-[2.75/1] overflow-hidden rounded-md">
          <SportBackdrop sport={v.sports[0]} scrim="light" />
        </div>
      )}
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-content-emphasis font-medium">
          {v.publicSlug ? (
            <Link
              href={`/venues/${encodeURIComponent(v.publicSlug)}`}
              className="outline-none after:absolute after:inset-0 after:rounded-[inherit] hover:underline"
            >
              {v.name}
            </Link>
          ) : (
            v.name
          )}
        </h2>
        <FavouriteButton venueId={v.id} className="ml-auto" />
        {v.reviewCount > 0 && (
          // icon={null}: the badge's default status glyph is a check or an
          // ⓘ, which says "state" on what is a fact. The ★ is the glyph here.
          <StatusBadge variant="success" icon={null} className="shrink-0">
            {format.number(v.avgRating, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ★
          </StatusBadge>
        )}
      </div>

      {/* The city in the page's language, from the catalogue (#357, A07):
          "София", not "Sofia, BG". Every venue here is in Bulgaria, so the
          country code said nothing; a city not in src/lib/geo/cities.ts
          shows as the club typed it. */}
      <p className="text-content-muted mt-1 text-sm">
        {cityLabel(tCities, v.city)}
        {/* How far, near me (#697): «София · 3,2 км». */}
        {distanceKm !== undefined &&
          ` · ${t('near.distance', {
            km: format.number(distanceKm, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
          })}`}
      </p>

      {v.sports.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1">
          {/* The catalogue's name for the sport, not the enum lower-cased:
              `table_tennis` was on every card, in English, on a Bulgarian
              page. `sports.*` carries every value of the Sport enum. */}
          {/* At most three tags in all, as the phone (#697): price below,
              the rating above, and the sports in what is left; sports that
              do not all fit are one «N спорта». */}
          {v.sports.length <= (v.reviewCount > 0 ? 1 : 2) ? (
            v.sports.map((s) => (
              <StatusBadge key={s} variant="neutral" icon={null}>
                {tSports(s as never)}
              </StatusBadge>
            ))
          ) : (
            <StatusBadge
              variant="neutral"
              icon={null}
              title={v.sports.map((s) => tSports(s as never)).join(', ')}
            >
              {t('sportCount', { count: v.sports.length })}
            </StatusBadge>
          )}
        </div>
      )}

      {v.fromPriceCents !== null && (
        <p className="text-content-subtle mt-3 text-xs">
          {/* Formatted through Intl, not `€` + toFixed. Bulgarian writes the
              amount before the symbol and uses a comma for the decimal
              separator — "24,00 €", not "€24.00". */}
          {t('priceFrom', {
            price: format.number(v.fromPriceCents / 100, { style: 'currency', currency: 'EUR' }),
          })}
        </p>
      )}

      {v.nextFreeStarts && <FreeStarts venue={v} starts={v.nextFreeStarts} now={now} />}
    </Card>
  );
}

/**
 * The card's free-time chips (#667, owner 2026-12-22): the next three times
 * from now that a court of the chosen sport is free to start, in the venue's
 * own time, tomorrow's said as «утре 09:00». The server works them out with
 * the slot picker's arithmetic (`loadNextFreeStarts`); a card whose read
 * carried none at all (the map, the favourites) shows nothing, and one with
 * an empty list says there is nothing free today or tomorrow.
 *
 * Not links: the whole card is the link to the venue, whose picker opens on
 * today with tomorrow one tap away.
 *
 * `now` is the list's clock (`useListClock`), not `new Date()` here: the
 * server and the hydrating browser must leave out the same starts and say
 * «утре» for the same ones, or React finds different markup.
 */
function FreeStarts({
  venue: v,
  starts,
  now,
}: {
  venue: VenueSummary;
  starts: string[];
  now: number;
}) {
  const t = useTranslations('venues.free');
  const format = useFormatter();
  const chips = freeStartChips(starts, v.timezone, new Date(now));

  if (chips.length === 0) {
    return (
      <p className="text-content-muted mt-3 text-xs" data-testid="venue-free-none">
        {t('none')}
      </p>
    );
  }
  return (
    <ul aria-label={t('label')} className="mt-3 flex flex-wrap gap-1" data-testid="venue-free">
      {chips.map((c) => {
        const time = format.dateTime(new Date(c.startTs), {
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
          timeZone: v.timezone,
        });
        return (
          <li key={c.startTs}>
            <StatusBadge variant="success" icon={null}>
              {c.tomorrow ? t('tomorrow', { time }) : time}
            </StatusBadge>
          </li>
        );
      })}
    </ul>
  );
}
