import { render, screen } from '@testing-library/react';
import type { SportType } from '@prisma/client';
import { SWRConfig } from 'swr';

import { DayGrid } from '@/app/(app)/t/[slug]/admin/calendar/DayGrid';
import { CourtsBoard } from '@/app/(app)/t/[slug]/admin/courts/CourtsBoard';
import { PricingBoard } from '@/app/(app)/t/[slug]/admin/pricing/PricingBoard';
import { AdminTournaments } from '@/app/(app)/t/[slug]/admin/tournaments/AdminTournaments';
import { TooltipProvider } from '@/components/ui/tooltip';
import { __resetSessionExpiryForTests } from '@/lib/auth/session-expiry';
import { DataProvider, ViewerScope } from '@/lib/data/provider';
import { __resetViewerForTests } from '@/lib/data/viewer';
import type { ResourceNouns } from '@/lib/sports/resource-kinds';
import { sportNouns } from '@/lib/sports/resources';

import { messages as bg, enMessages as en, withIntl } from '../helpers/intl';

/**
 * A CLUB WITH NO COURT YET STILL HEARS WHAT IT OFFERS (#724).
 *
 * #773 worded the notices a club reads before it has anything to play on for
 * every place («Още няма места за игра»). The owner (2026-12-22): they follow
 * the club's sports, as the rest of the admin follows its resources. Each
 * case goes from the sports (`sportNouns`, as `clubPlaceNouns` reads them off
 * the club's tournaments and coaches) to the notice the screen shows, against
 * the real Bulgarian catalogue: karting reads «писта», football «игрище»,
 * padel «корт», table tennis «маса», and several sports a list. Only a club
 * none of whose sports is known reads the neutral wording. The English
 * catalogue is rendered too, for one noun, a list and the neutral wording.
 */

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    refresh: jest.fn(),
    push: jest.fn(),
    replace: jest.fn(),
    prefetch: jest.fn(),
  }),
}));
jest.mock('@/app/(app)/t/[slug]/admin/courts/actions', () => ({
  archiveCourtAction: jest.fn(),
  createCourtAction: jest.fn(),
  updateCourtAction: jest.fn(),
}));
jest.mock('@/app/(app)/t/[slug]/admin/pricing/actions', () => ({
  deletePricingRuleAction: jest.fn(),
  createPricingRuleAction: jest.fn(),
  updatePricingRuleAction: jest.fn(),
}));
jest.mock('@/app/(app)/t/[slug]/admin/calendar/actions', () => ({
  markNoShowAction: jest.fn(),
  markPlayerNoShowAction: jest.fn(),
  refreshDiaryDayAction: jest.fn(() => new Promise(() => {})),
}));

beforeEach(() => {
  __resetSessionExpiryForTests();
  __resetViewerForTests();
});

/** The sports a club is known by, and what each notice then says. */
const CASES: Array<{
  sports: SportType[];
  nouns: ResourceNouns;
  empty: string;
  needVenue: string;
  pricing: string;
  calendar: string;
  tournaments: string;
}> = [
  {
    sports: ['KARTING'],
    nouns: 'track',
    empty: 'Още няма писти',
    needVenue: 'Пистите се добавят в него.',
    pricing: 'Първо добавете писта',
    calendar: 'Първо добавете писта — календарът показва пистите на клуба.',
    tournaments: 'Първо добавете обект с писти',
  },
  {
    sports: ['FOOTBALL'],
    nouns: 'pitch',
    empty: 'Още няма игрища',
    needVenue: 'Игрищата се добавят в него.',
    pricing: 'Първо добавете игрище',
    calendar: 'Първо добавете игрище — календарът показва игрищата на клуба.',
    tournaments: 'Първо добавете обект с игрища',
  },
  {
    sports: ['PADEL'],
    nouns: 'court',
    empty: 'Още няма кортове',
    needVenue: 'Кортовете се добавят в него.',
    pricing: 'Първо добавете корт',
    calendar: 'Първо добавете корт — календарът показва кортовете на клуба.',
    tournaments: 'Първо добавете обект с кортове',
  },
  {
    sports: ['TABLE_TENNIS'],
    nouns: 'table',
    empty: 'Още няма маси',
    needVenue: 'Масите се добавят в него.',
    pricing: 'Първо добавете маса',
    calendar: 'Първо добавете маса — календарът показва масите на клуба.',
    tournaments: 'Първо добавете обект с маси',
  },
  {
    sports: ['ESPORTS'],
    nouns: 'hall',
    empty: 'Още няма зали',
    needVenue: 'Залите се добавят в него.',
    pricing: 'Първо добавете зала',
    calendar: 'Първо добавете зала — календарът показва залите на клуба.',
    tournaments: 'Първо добавете обект със зали',
  },
  {
    // Several kinds: one wording, the list filled in the owner's order.
    sports: ['KARTING', 'PADEL', 'FOOTBALL'],
    nouns: 'courtPitchTrack',
    empty: 'Още няма кортове, игрища и писти',
    needVenue: 'Кортове, игрища и писти се добавят в него.',
    pricing: 'Първо добавете корт, игрище или писта',
    calendar: 'Първо добавете корт, игрище или писта — календарът има колона за всяко място.',
    tournaments: 'Първо добавете обект, в който има кортове, игрища и писти',
  },
];

const NEUTRAL = {
  empty: bg.admin.courts.neutral.empty.title,
  needVenue: bg.admin.courts.neutral.needVenue,
  pricing: bg.admin.pricing.neutral.noCourts.title,
  calendar: bg.admin.calendar.neutral.noCourts,
  tournaments: bg.admin.tournaments.neutral.noVenues,
};

type Locale = 'bg' | 'en';

function courtsBoard(
  clubNouns: ResourceNouns | null,
  venues = [{ id: 'v1', name: 'Основен' }],
  locale: Locale = 'bg',
) {
  return render(
    withIntl(<CourtsBoard slug="club" courts={[]} venues={venues} clubNouns={clubNouns} />, locale),
  );
}

function pricingBoard(clubNouns: ResourceNouns | null, locale: Locale = 'bg') {
  return render(
    withIntl(
      <PricingBoard slug="club" courts={[]} rulesByCourt={{}} clubNouns={clubNouns} />,
      locale,
    ),
  );
}

let club = 0;
function dayGrid(clubNouns: ResourceNouns | null, locale: Locale = 'bg') {
  return render(
    withIntl(
      <DayGrid
        // The grid keeps module state per club, as in the app.
        slug={`nouns-${++club}`}
        requestedDay="2026-09-29"
        day={{
          isoDay: '2026-09-29',
          prevDay: '2026-09-28',
          nextDay: '2026-09-30',
          isToday: false,
          dayLabel: 'вторник, 29 септември 2026 г.',
          courts: [],
          bookings: [],
          firstHour: 8,
          lastHour: 22,
          renderedAt: Date.now(),
        }}
        clubNouns={clubNouns}
      />,
      locale,
    ),
  );
}

function tournaments(clubNouns: ResourceNouns | null, locale: Locale = 'bg') {
  return render(
    withIntl(
      <DataProvider>
        <SWRConfig value={{ provider: () => new Map(), revalidateOnMount: false }}>
          <TooltipProvider>
            <ViewerScope viewerId="u_owner">
              <AdminTournaments
                slug="club"
                seed={[]}
                venues={[]}
                onlineFees={false}
                clubNouns={clubNouns}
              />
            </ViewerScope>
          </TooltipProvider>
        </SWRConfig>
      </DataProvider>,
      locale,
    ),
  );
}

describe.each(CASES)('a club known by $sports and nothing to play on yet', (c) => {
  it(`its sports read as «${c.nouns}»`, () => {
    expect(sportNouns(c.sports)).toBe(c.nouns);
  });

  it('the courts screen says there are none of its own kind', () => {
    courtsBoard(c.nouns);
    expect(screen.getByText(c.empty)).toBeInTheDocument();
    expect(screen.queryByText(/място за игра|места за игра/)).toBeNull();
  });

  it('a club with no venue is told what goes in one', () => {
    courtsBoard(c.nouns, []);
    expect(screen.getByText(`Първо добавете обект. ${c.needVenue}`)).toBeInTheDocument();
  });

  it('pricing, the calendar and tournaments say to add one of its kind', () => {
    const p = pricingBoard(c.nouns);
    expect(screen.getByText(c.pricing)).toBeInTheDocument();
    p.unmount();

    const d = dayGrid(c.nouns);
    expect(screen.getByText(c.calendar)).toBeInTheDocument();
    d.unmount();

    tournaments(c.nouns);
    expect(screen.getByText(`${c.tournaments}: турнирът се играе в него.`)).toBeInTheDocument();
  });
});

describe('a club none of whose sports is known', () => {
  it('reads the neutral wording everywhere, and the court nowhere', () => {
    expect(sportNouns([])).toBeNull();

    const b = courtsBoard(null, []);
    expect(screen.getByText(NEUTRAL.empty)).toBeInTheDocument();
    expect(screen.getByText(NEUTRAL.needVenue)).toBeInTheDocument();
    // The button still offers to add a court: it has no neutral wording,
    // and it is disabled without a venue anyway.
    b.unmount();

    const p = pricingBoard(null);
    expect(screen.getByText(NEUTRAL.pricing)).toBeInTheDocument();
    expect(screen.queryByText(/корт/i)).toBeNull();
    p.unmount();

    const d = dayGrid(null);
    expect(screen.getByText(NEUTRAL.calendar)).toBeInTheDocument();
    d.unmount();

    tournaments(null);
    expect(screen.getByText(NEUTRAL.tournaments)).toBeInTheDocument();
  });
});

/**
 * The same notices in English. The placeholder-parity guardrail only proves
 * the keys and slots match; this proves the English sentences a club reads.
 * `null` is the neutral wording.
 */
const EN_CASES: Array<{
  nouns: ResourceNouns | null;
  empty: string;
  needVenue: string;
  pricing: string;
  calendar: string;
  tournaments: string;
}> = [
  {
    nouns: 'track',
    empty: 'No tracks yet',
    needVenue: 'Add a venue first. Tracks are added to a venue.',
    pricing: 'Add a track first',
    calendar: 'Add a track first — the calendar has a column for each one.',
    tournaments: 'Add a venue with tracks first: the tournament is played there.',
  },
  {
    nouns: 'courtPitchTrack',
    empty: 'No courts, pitches and tracks yet',
    needVenue: 'Add a venue first. Courts, pitches and tracks are added to a venue.',
    pricing: 'Add a court, pitch or track first',
    calendar: 'Add a court, pitch or track first — the calendar has a column for each one.',
    tournaments:
      'Add a venue with courts, pitches and tracks first: the tournament is played there.',
  },
  {
    nouns: null,
    empty: en.admin.courts.neutral.empty.title,
    needVenue: en.admin.courts.neutral.needVenue,
    pricing: en.admin.pricing.neutral.noCourts.title,
    calendar: en.admin.calendar.neutral.noCourts,
    tournaments: en.admin.tournaments.neutral.noVenues,
  },
];

describe.each(EN_CASES)('in English, a club known as $nouns', (c) => {
  it('the courts screen, pricing, the calendar and tournaments say so', () => {
    const b = courtsBoard(c.nouns, [], 'en');
    expect(screen.getByText(c.empty)).toBeInTheDocument();
    expect(screen.getByText(c.needVenue)).toBeInTheDocument();
    b.unmount();

    const p = pricingBoard(c.nouns, 'en');
    expect(screen.getByText(c.pricing)).toBeInTheDocument();
    p.unmount();

    const d = dayGrid(c.nouns, 'en');
    expect(screen.getByText(c.calendar)).toBeInTheDocument();
    d.unmount();

    tournaments(c.nouns, 'en');
    expect(screen.getByText(c.tournaments)).toBeInTheDocument();
  });
});
