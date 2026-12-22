import type { Role } from '@prisma/client';
import { NextRequest } from 'next/server';

import { loadNextFreeStarts } from '@/app-layer/usecases/next-free-starts';
import { kindForRole } from '@/lib/auth/account-kind';

import { prismaTestClient, resetDatabase, seedTenant, type SeededTenant } from '../helpers/db';
import { asAppSuperuser, asAppUser, expectRlsIsolated } from '../helpers/rls';
import { readSpec, specProblems } from '../helpers/spec-conformance';

/**
 * A venue's opening hours and amenities, and the cards' free-time chips
 * (#667, owner 2026-12-22), against a real database.
 *
 *   the admin write   through the real «Информация» action: a whole week and
 *                     a list of ticks, checked whole, audited, OWNER and
 *                     MANAGER only, and never onto another club's venue
 *   the public read   the venue detail, the list card, the near-me card and
 *                     the club, each as the spec says
 *   the chips         the next three free starts from now, any court of the
 *                     sport, rolling into tomorrow; none for a sport the
 *                     venue has no court of
 */

let signedInAs = '';

jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), revalidateTag: jest.fn() }));
jest.mock('@/lib/auth/page-context', () => {
  const actual = jest.requireActual('@/lib/auth/page-context');
  return {
    ...actual,
    requireTenantAction: async (slug: string, permission: string) => {
      const res = await actual.membershipContext(signedInAs, slug);
      if (res.kind !== 'ok' || !res.ctx.permissions.includes(permission)) {
        throw new actual.TenantActionDeniedError(slug, permission);
      }
      return res.ctx;
    },
  };
});

import { saveVenueInfoAction } from '@/app/(app)/t/[slug]/admin/photos/actions';
import { GET as clubRoute } from '@/app/api/v1/clubs/[slug]/route';
import { GET as venueRoute } from '@/app/api/v1/venues/[id]/route';
import { GET as mapRoute } from '@/app/api/v1/venues/map/route';
import { GET as nearRoute } from '@/app/api/v1/venues/near/route';
import { GET as listRoute } from '@/app/api/v1/venues/route';

const db = prismaTestClient();
const spec = readSpec();

/** `time` columns arrive as 1970-01-01 UTC: the wall clock is in the UTC fields. */
const clock = (hhmm: string) => new Date(`1970-01-01T${hhmm}:00Z`);

describe('a venue’s opening hours and amenities (#667)', () => {
  let club: SeededTenant;
  let other: SeededTenant;
  let venueId: string;
  let otherVenueId: string;
  let tag: string;

  async function venueFor(tenantId: string, name: string) {
    const v = await asAppSuperuser(db, (tx) =>
      tx.venue.create({
        data: {
          tenantId,
          name,
          slug: `site-${Math.random().toString(36).slice(2, 10)}`,
          addressLine: 'bul. Vitosha 1',
          city: 'Sofia',
          lat: 42.6977,
          lng: 23.3219,
          timezone: 'Europe/Sofia',
          email: `site-${Math.random().toString(36).slice(2, 10)}@test.invalid`,
          description: 'Typed at onboarding',
        },
        select: { id: true },
      }),
    );
    return v.id;
  }

  /** A court open every day `open`–`close`, booked by the hour on half hours (the defaults). */
  async function court(
    tenantId: string,
    venue: string,
    sport: 'PADEL' | 'TENNIS',
    open: string,
    close: string,
  ) {
    return asAppSuperuser(db, async (tx) => {
      const r = await tx.resource.create({
        data: {
          tenantId,
          venueId: venue,
          name: `${sport} ${Math.random().toString(36).slice(2, 6)}`,
          sport,
          surface: 'HARD',
          basePriceCents: 2400,
        },
        select: { id: true },
      });
      await tx.resourceAvailability.createMany({
        data: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
          tenantId,
          resourceId: r.id,
          dayOfWeek,
          openTime: clock(open),
          closeTime: clock(close),
        })),
      });
      return r.id;
    });
  }

  async function member(tenant: SeededTenant, role: Role): Promise<string> {
    const user = await asAppSuperuser(db, (tx) =>
      tx.user.create({
        data: {
          email: `${role.toLowerCase()}-${Math.random().toString(36).slice(2, 8)}@test.invalid`,
          name: role,
          accountKind: kindForRole(role),
        },
        select: { id: true },
      }),
    );
    await asAppSuperuser(db, (tx) =>
      tx.tenantMembership.create({
        data: { tenantId: tenant.tenantId, userId: user.id, role, status: 'ACTIVE' },
      }),
    );
    return user.id;
  }

  /** The venue card's form as the board sends it: the week per day, the ticks as `amenity`. */
  function form(opts: {
    description?: string;
    days?: Record<number, [string, string]>;
    amenities?: string[];
    facilities?: boolean;
  }) {
    const f = new FormData();
    f.set('description', opts.description ?? 'Typed at onboarding');
    f.set('phone', '');
    if (opts.facilities !== false) f.set('facilities', '1');
    for (const [d, [from, to]] of Object.entries(opts.days ?? {})) {
      f.set(`open-${d}`, 'on');
      f.set(`from-${d}`, from);
      f.set(`to-${d}`, to);
    }
    for (const a of opts.amenities ?? []) f.append('amenity', a);
    return f;
  }
  const save = (id: string, f: FormData) => saveVenueInfoAction(club.tenantSlug, id, null, f);

  const stored = (id: string) =>
    asAppSuperuser(db, async (tx) => ({
      hours: await tx.venueHours.findMany({
        where: { venueId: id },
        select: { tenantId: true, dayOfWeek: true, openMinute: true, closeMinute: true },
        orderBy: { dayOfWeek: 'asc' },
      }),
      amenityIds: (
        await tx.venue.findUniqueOrThrow({ where: { id }, select: { amenityIds: true } })
      ).amenityIds,
      description: (
        await tx.venue.findUniqueOrThrow({ where: { id }, select: { description: true } })
      ).description,
    }));

  const audits = () =>
    asAppSuperuser(db, (tx) =>
      tx.auditEntry.findMany({
        where: { tenantId: club.tenantId, action: 'VENUE_FACILITIES_CHANGED' },
        select: { actorUserId: true, entity: true, entityId: true, detailsJson: true },
        orderBy: { createdAt: 'asc' },
      }),
    );

  const WEEK = { 1: ['08:00', '22:00'], 2: ['08:00', '22:00'], 6: ['09:00', '00:00'] } as Record<
    number,
    [string, string]
  >;

  beforeEach(async () => {
    await resetDatabase(db);
    club = await seedTenant({}, db);
    other = await seedTenant({}, db);
    signedInAs = club.userId;
    tag = `Hours ${Math.random().toString(36).slice(2, 10)}`;
    venueId = await venueFor(club.tenantId, `${tag} A`);
    otherVenueId = await venueFor(other.tenantId, `${tag} B`);
  });

  // ─── the admin write ───────────────────────────────────────────────

  it('the owner saves a week and the amenities: rows per open day, codes on the venue, audited', async () => {
    await expect(
      save(venueId, form({ days: WEEK, amenities: ['SHOWERS', 'PARKING'] })),
    ).resolves.toEqual({ ok: true });

    const s = await stored(venueId);
    expect(s.hours).toEqual([
      { tenantId: club.tenantId, dayOfWeek: 1, openMinute: 480, closeMinute: 1320 },
      { tenantId: club.tenantId, dayOfWeek: 2, openMinute: 480, closeMinute: 1320 },
      // Closing at 00:00 is closing at midnight, the end of the day.
      { tenantId: club.tenantId, dayOfWeek: 6, openMinute: 540, closeMinute: 1440 },
    ]);
    // In the list's order, whatever order they were ticked in.
    expect(s.amenityIds).toEqual(['PARKING', 'SHOWERS']);

    const [entry, ...more] = await audits();
    expect(more).toHaveLength(0);
    expect(entry).toMatchObject({
      actorUserId: club.userId,
      entity: 'Venue',
      entityId: venueId,
      detailsJson: {
        before: { hours: [], amenities: [] },
        after: {
          hours: [
            { dayOfWeek: 1, open: '08:00', close: '22:00' },
            { dayOfWeek: 2, open: '08:00', close: '22:00' },
            { dayOfWeek: 6, open: '09:00', close: '24:00' },
          ],
          amenities: ['PARKING', 'SHOWERS'],
        },
      },
    });
  });

  it('the week is replaced whole; the same week again writes nothing; an empty one clears it', async () => {
    await save(venueId, form({ days: WEEK, amenities: ['CAFE'] }));
    await save(venueId, form({ days: WEEK, amenities: ['CAFE'] }));
    expect(await audits()).toHaveLength(1);

    await save(venueId, form({ days: { 0: ['10:00', '18:00'] }, amenities: [] }));
    expect((await stored(venueId)).hours.map((h) => h.dayOfWeek)).toEqual([0]);
    expect((await stored(venueId)).amenityIds).toEqual([]);

    await save(venueId, form({}));
    expect((await stored(venueId)).hours).toEqual([]);
    expect(await audits()).toHaveLength(3);
  });

  it('a form without the week (one open from before #667) leaves the week alone', async () => {
    await save(venueId, form({ days: WEEK, amenities: ['CAFE'] }));
    await expect(
      save(venueId, form({ description: 'Нов текст', facilities: false })),
    ).resolves.toEqual({ ok: true });
    const s = await stored(venueId);
    expect(s.description).toBe('Нов текст');
    expect(s.hours).toHaveLength(3);
    expect(s.amenityIds).toEqual(['CAFE']);
  });

  it('a day that closes before it opens refuses the whole card: nothing is written', async () => {
    await save(venueId, form({ days: WEEK }));
    await expect(
      save(
        venueId,
        form({
          description: 'Не се записва',
          days: { ...WEEK, 3: ['22:00', '08:00'] },
          amenities: ['CAFE'],
        }),
      ),
    ).resolves.toEqual({ ok: false, error: 'HOURS_INVALID' });

    const s = await stored(venueId);
    // One transaction: the description typed with it is not saved either.
    expect(s.description).toBe('Typed at onboarding');
    expect(s.hours.map((h) => h.dayOfWeek)).toEqual([1, 2, 6]);
    expect(s.amenityIds).toEqual([]);
  });

  it('an amenity that is not on the list is refused, not dropped', async () => {
    await expect(
      save(venueId, form({ days: WEEK, amenities: ['PARKING', 'SAUNA'] })),
    ).resolves.toEqual({ ok: false, error: 'AMENITY_UNKNOWN' });
    expect((await stored(venueId)).hours).toEqual([]);
  });

  it('another club’s venue is not found, and keeps no hours', async () => {
    await expect(save(otherVenueId, form({ days: WEEK }))).resolves.toEqual({
      ok: false,
      error: 'VENUE_NOT_FOUND',
    });
    expect((await stored(otherVenueId)).hours).toEqual([]);
  });

  it('a MANAGER may; STAFF, COACH and a player of the club may not', async () => {
    signedInAs = await member(club, 'MANAGER');
    await expect(save(venueId, form({ days: WEEK }))).resolves.toEqual({ ok: true });

    for (const role of ['STAFF', 'COACH', 'PLAYER'] as const) {
      signedInAs = await member(club, role);
      await expect(save(venueId, form({ days: {}, amenities: ['CAFE'] }))).rejects.toThrow();
    }
    expect((await stored(venueId)).hours).toHaveLength(3);
    expect((await stored(venueId)).amenityIds).toEqual([]);
  });

  // ─── what the database holds the rows to ───────────────────────────

  it('row security: a club reads and writes only its own venues’ hours', async () => {
    await save(venueId, form({ days: WEEK }));
    await expectRlsIsolated(db, (tx) => tx.venueHours.findMany());
    expect(await asAppUser(db, other.tenantId, (tx) => tx.venueHours.findMany())).toHaveLength(0);
    expect(await asAppUser(db, club.tenantId, (tx) => tx.venueHours.findMany())).toHaveLength(3);

    // Its own tenantId on another club's venue: the trigger refuses it, so the
    // other venue's page can never show hours this club wrote.
    await expect(
      asAppUser(db, club.tenantId, (tx) =>
        tx.venueHours.create({
          data: {
            tenantId: club.tenantId,
            venueId: otherVenueId,
            dayOfWeek: 1,
            openMinute: 480,
            closeMinute: 1320,
          },
        }),
      ),
    ).rejects.toThrow();
  });

  it('the database refuses a day that closes before it opens, or off the quarter hour', async () => {
    for (const [openMinute, closeMinute] of [
      [600, 540],
      [600, 600],
      [605, 900],
      [600, 1445],
    ]) {
      await expect(
        asAppSuperuser(db, (tx) =>
          tx.venueHours.create({
            data: { tenantId: club.tenantId, venueId, dayOfWeek: 1, openMinute, closeMinute },
          }),
        ),
      ).rejects.toThrow(/venue_hours_/);
    }
    await expect(
      asAppSuperuser(db, (tx) =>
        tx.venue.update({ where: { id: venueId }, data: { amenityIds: ['free text'] } }),
      ),
    ).rejects.toThrow(/venue_amenity_ids_shape/);
  });

  // ─── the public read ───────────────────────────────────────────────

  it('the venue detail, the list card and the club carry them, as the spec says', async () => {
    await court(club.tenantId, venueId, 'PADEL', '08:00', '22:00');
    await save(venueId, form({ days: WEEK, amenities: ['FLOODLIGHTS', 'PARKING'] }));
    const hours = [
      { dayOfWeek: 1, open: '08:00', close: '22:00' },
      { dayOfWeek: 2, open: '08:00', close: '22:00' },
      { dayOfWeek: 6, open: '09:00', close: '24:00' },
    ];

    const detail = await venueRoute(new NextRequest(`http://localhost/api/v1/venues/${venueId}`), {
      params: Promise.resolve({ id: venueId }),
    });
    expect(detail.status).toBe(200);
    const d = ((await detail.json()) as { data: Record<string, unknown> }).data;
    expect(d).toMatchObject({ amenities: ['PARKING', 'FLOODLIGHTS'], hours });
    expect(d).not.toHaveProperty('nextFreeStarts');
    expect(specProblems(spec, spec.components.schemas.VenueDetail!, d)).toEqual([]);

    const list = await listRoute(
      new NextRequest(`http://localhost/api/v1/venues?q=${encodeURIComponent(tag)}`),
      undefined,
    );
    const items = ((await list.json()) as { data: { items: Array<Record<string, unknown>> } }).data
      .items;
    const card = items.find((i) => i.id === venueId)!;
    expect(card).toMatchObject({
      timezone: 'Europe/Sofia',
      amenities: ['PARKING', 'FLOODLIGHTS'],
      hours,
    });
    expect(specProblems(spec, spec.components.schemas.VenueSummary!, card)).toEqual([]);
    // A venue whose club has given nothing: empty lists, not absent ones.
    expect(items.find((i) => i.id === otherVenueId)).toMatchObject({ amenities: [], hours: [] });

    const res = await clubRoute(
      new NextRequest(`http://localhost/api/v1/clubs/${club.tenantSlug}`),
      {
        params: Promise.resolve({ slug: club.tenantSlug }),
      },
    );
    const clubBody = (await res.json()) as {
      data: { venues: Array<{ id: string; amenities: string[]; hours: unknown }> };
    };
    expect(clubBody.data.venues.find((v) => v.id === venueId)).toMatchObject({
      amenities: ['PARKING', 'FLOODLIGHTS'],
      hours,
    });
  });

  it('a venue with nothing given reads as empty lists', async () => {
    await court(other.tenantId, otherVenueId, 'PADEL', '08:00', '22:00');
    const detail = await venueRoute(
      new NextRequest(`http://localhost/api/v1/venues/${otherVenueId}`),
      { params: Promise.resolve({ id: otherVenueId }) },
    );
    expect(((await detail.json()) as { data: unknown }).data).toMatchObject({
      amenities: [],
      hours: [],
    });
  });

  // ─── the chips ─────────────────────────────────────────────────────

  describe('the cards’ free-time chips', () => {
    // Wednesday 2030-06-12, 20:10 in Sofia (UTC+3): far enough ahead that a
    // booking can be written for it, and late enough that today runs out.
    const NOW = new Date('2030-06-12T17:10:00Z');
    const at = (iso: string) => new Date(iso);
    const chips = async (sport?: 'PADEL' | 'TENNIS', now = NOW) => {
      const map = await asAppSuperuser(db, (tx) =>
        loadNextFreeStarts(tx, [{ id: venueId, timezone: 'Europe/Sofia' }], { sport, now }),
      );
      return map!.get(venueId)!.map((d) => d.toISOString());
    };

    it('the next three free starts from now, rolling into tomorrow when today runs out', async () => {
      await court(club.tenantId, venueId, 'PADEL', '08:00', '22:00');
      // 20:30 and 21:00 still fit an hour before 22:00; 21:30 does not. Then
      // tomorrow's first: 08:00 local, 05:00Z.
      expect(await chips('PADEL')).toEqual([
        '2030-06-12T17:30:00.000Z',
        '2030-06-12T18:00:00.000Z',
        '2030-06-13T05:00:00.000Z',
      ]);
    });

    it('a booked time is not offered; any free court is', async () => {
      const first = await court(club.tenantId, venueId, 'PADEL', '08:00', '22:00');
      await asAppSuperuser(db, (tx) =>
        tx.booking.create({
          data: {
            tenantId: club.tenantId,
            resourceId: first,
            startTs: at('2030-06-12T17:30:00Z'), // 20:30–21:30 Sofia
            endTs: at('2030-06-12T18:30:00Z'),
            status: 'CONFIRMED',
            totalCents: 2400,
            idempotencyKey: `chips-${Date.now()}`,
          },
        }),
      );
      // The only court is taken at 20:30 and 21:00: tomorrow fills all three.
      expect(await chips('PADEL')).toEqual([
        '2030-06-13T05:00:00.000Z',
        '2030-06-13T05:30:00.000Z',
        '2030-06-13T06:00:00.000Z',
      ]);

      // A second court free tonight: any court will do, each time once.
      await court(club.tenantId, venueId, 'PADEL', '08:00', '22:00');
      expect(await chips('PADEL')).toEqual([
        '2030-06-12T17:30:00.000Z',
        '2030-06-12T18:00:00.000Z',
        '2030-06-13T05:00:00.000Z',
      ]);
    });

    it('only the chosen sport’s courts; no court of it, no chips; no sport, every court', async () => {
      await court(club.tenantId, venueId, 'TENNIS', '06:00', '23:00');
      expect(await chips('PADEL')).toEqual([]);
      expect(await chips('TENNIS')).toEqual([
        '2030-06-12T17:30:00.000Z',
        '2030-06-12T18:00:00.000Z',
        '2030-06-12T18:30:00.000Z',
      ]);
      expect(await chips()).toEqual(await chips('TENNIS'));
    });

    it('never past tomorrow: a court closed tomorrow leaves fewer than three', async () => {
      const id = await court(club.tenantId, venueId, 'PADEL', '08:00', '22:00');
      // Thursday (4) closed: only tonight's two.
      await asAppSuperuser(db, (tx) =>
        tx.resourceAvailability.deleteMany({ where: { resourceId: id, dayOfWeek: 4 } }),
      );
      expect(await chips('PADEL')).toEqual([
        '2030-06-12T17:30:00.000Z',
        '2030-06-12T18:00:00.000Z',
      ]);
    });

    it('a slot under way is not a chip; the opening hours the club gave play no part', async () => {
      await court(club.tenantId, venueId, 'PADEL', '08:00', '22:00');
      // Hours that say Sundays only change nothing: booking follows the courts.
      await save(venueId, form({ days: { 0: ['10:00', '11:00'] } }));
      // 20:30 exactly: the 20:30 slot has begun.
      expect(await chips('PADEL', new Date('2030-06-12T17:30:00Z'))).toEqual([
        '2030-06-12T18:00:00.000Z',
        '2030-06-13T05:00:00.000Z',
        '2030-06-13T05:30:00.000Z',
      ]);
    });

    it('a page of venues is two queries, not two per venue', async () => {
      const ids = [venueId];
      for (let i = 0; i < 4; i++) {
        const v = await venueFor(club.tenantId, `${tag} ${i}`);
        await court(club.tenantId, v, 'PADEL', '08:00', '22:00');
        ids.push(v);
      }
      // Every model call the use case makes, by name.
      const calls: string[] = [];
      const counting = (tx: typeof db): typeof db =>
        new Proxy(tx, {
          get(target, model) {
            const delegate = Reflect.get(target, model) as unknown;
            if (!delegate || typeof delegate !== 'object' || !('findMany' in delegate)) {
              return delegate;
            }
            return new Proxy(delegate, {
              get(d, method) {
                const fn = Reflect.get(d, method) as unknown;
                if (typeof fn !== 'function') return fn;
                return (...args: unknown[]) => {
                  calls.push(`${String(model)}.${String(method)}`);
                  return (fn as (...a: unknown[]) => unknown).apply(d, args);
                };
              },
            });
          },
        });
      const map = await asAppSuperuser(db, (tx) =>
        loadNextFreeStarts(
          counting(tx),
          ids.map((id) => ({ id, timezone: 'Europe/Sofia' })),
          { sport: 'PADEL', now: NOW },
        ),
      );
      expect(calls).toEqual(['resource.findMany', 'booking.findMany']);
      expect([...map!.keys()].sort()).toEqual([...ids].sort());
      // The four new venues have a court; the first has none.
      expect(map!.get(venueId)).toEqual([]);
      for (const id of ids.slice(1)) expect(map!.get(id)).toHaveLength(3);
    });

    it('GET /venues and GET /venues/near carry them; the clubs map does not', async () => {
      // Open all day, every day: whatever the real time, three starts are ahead.
      await court(club.tenantId, venueId, 'PADEL', '00:00', '23:59');
      const now = Date.now();

      const list = await listRoute(
        new NextRequest(`http://localhost/api/v1/venues?sport=PADEL&q=${encodeURIComponent(tag)}`),
        undefined,
      );
      const [card] = (
        (await list.json()) as {
          data: { items: Array<{ id: string; nextFreeStarts?: string[] }> };
        }
      ).data.items;
      expect(card!.id).toBe(venueId);
      expect(card!.nextFreeStarts).toHaveLength(3);
      for (const s of card!.nextFreeStarts!) {
        expect(s).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00Z$/);
        expect(Date.parse(s)).toBeGreaterThan(now);
      }
      expect(specProblems(spec, spec.components.schemas.VenueSummary!, card)).toEqual([]);

      const near = await nearRoute(
        new NextRequest(
          `http://localhost/api/v1/venues/near?lat=42.6977&lng=23.3219&radiusKm=1&q=${encodeURIComponent(tag)}`,
        ),
        undefined,
      );
      expect(near.status).toBe(200);
      const nearCards = (
        (await near.json()) as {
          data: { venues: Array<{ id: string; nextFreeStarts?: string[] }> };
        }
      ).data.venues;
      expect(nearCards.find((v) => v.id === venueId)!.nextFreeStarts).toEqual(card!.nextFreeStarts);
      // The other club's venue has no court: an empty list, not an absent one.
      expect(nearCards.find((v) => v.id === otherVenueId)!.nextFreeStarts).toEqual([]);

      const map = await mapRoute(
        new NextRequest(`http://localhost/api/v1/venues/map?q=${encodeURIComponent(tag)}`),
        undefined,
      );
      const pins = ((await map.json()) as { data: { venues: Array<Record<string, unknown>> } }).data
        .venues;
      expect(pins.length).toBeGreaterThan(0);
      for (const p of pins) expect(p).not.toHaveProperty('nextFreeStarts');
    });
  });
});
