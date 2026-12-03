/** @jest-environment node */

import { readFileSync } from 'node:fs';
import path from 'node:path';

import { getToken } from 'next-auth/jwt';
import { NextRequest } from 'next/server';

import { GET } from '@/app/api/v1/sports/[sport]/drills/route';

import { readSpec, specProblems } from '../../helpers/spec-conformance';

/**
 * GET /api/v1/sports/{sport}/drills (owner 2026-12-03): public, in the
 * request's language, cached for an hour; 200 with no drills for a sport
 * that has none yet.
 */

// The drills are files: the route never loads the database client, directly
// or through anything it imports. If it did, this suite would not load.
jest.mock('@/lib/db/prisma', () => {
  throw new Error('GET /sports/{sport}/drills must not touch the database');
});
// A signed-in caller's token carries the account's language.
jest.mock('next-auth/jwt', () => ({ getToken: jest.fn() }));

const FIXTURES = path.join(process.cwd(), 'tests/fixtures/drills');
const fixture = (sport: 'FOOTBALL' | 'TENNIS') =>
  JSON.parse(readFileSync(path.join(FIXTURES, `${sport}.json`), 'utf8')) as {
    drills: Array<{ animation: unknown }>;
  };

const previous = process.env.DRILLS_DIR;
beforeAll(() => {
  process.env.DRILLS_DIR = FIXTURES;
});
afterAll(() => {
  if (previous === undefined) delete process.env.DRILLS_DIR;
  else process.env.DRILLS_DIR = previous;
});

const get = async (sport: string, query = '', headers: Record<string, string> = {}) => {
  const res = await GET(
    new NextRequest(`http://t/api/v1/sports/${sport}/drills${query}`, { headers }),
    { params: Promise.resolve({ sport }) },
  );
  return { res, body: await res.json() };
};

const ENVELOPE = { $ref: '#/components/schemas/SportDrillsEnvelope' };

describe('GET /api/v1/sports/{sport}/drills', () => {
  it('answers the sport’s drills in the language asked, with no session', async () => {
    const { res, body } = await get('FOOTBALL', '?locale=en');
    expect(res.status).toBe(200);
    expect(body).toEqual({
      data: {
        sport: 'FOOTBALL',
        sports: ['TENNIS', 'FOOTBALL'],
        drills: [
          {
            id: 'fb-fixture-pass',
            title: 'Wall pass',
            goal: 'Pass accurately with the inside of your foot.',
            steps: [
              'Stand 5 m from the wall.',
              'Pass along the ground.',
              'Stop the ball as it comes back.',
            ],
            tips: ['Watch the ball onto your foot.'],
            safety: 'Use a solid wall away from windows.',
            level: 'easy',
            minutes: 8,
            equipment: ['ball', 'wall'],
            partner: false,
            animation: fixture('FOOTBALL').drills[0]!.animation,
          },
        ],
      },
    });
  });

  it('is Bulgarian unless asked otherwise, and follows the web’s language cookie', async () => {
    const title = async (query: string, headers: Record<string, string> = {}) =>
      (await get('FOOTBALL', query, headers)).body.data.drills[0].title as string;
    expect(await title('')).toBe('Пас в стена');
    expect(await title('?locale=xx')).toBe('Пас в стена');
    expect(await title('', { cookie: 'NEXT_LOCALE=en' })).toBe('Wall pass');
    // The query wins over the cookie: it is what the caller asked for by name.
    expect(await title('?locale=bg', { cookie: 'NEXT_LOCALE=en' })).toBe('Пас в стена');
  });

  it('a signed-in caller who names no language gets the account’s own', async () => {
    jest.mocked(getToken).mockResolvedValue({ sub: 'u1', locale: 'en' } as never);
    try {
      const title = async (query: string, headers: Record<string, string> = {}) =>
        (await get('FOOTBALL', query, headers)).body.data.drills[0].title as string;
      expect(await title('')).toBe('Wall pass');
      // Asked by name, the query and then the cookie still win.
      expect(await title('?locale=bg')).toBe('Пас в стена');
      expect(await title('', { cookie: 'NEXT_LOCALE=bg' })).toBe('Пас в стена');
    } finally {
      jest.mocked(getToken).mockReset();
    }
  });

  it('a drill with no safety note says null, and its tips may be empty', async () => {
    const { body } = await get('TENNIS', '?locale=bg');
    expect(body.data.drills.map((d: { id: string }) => d.id)).toEqual([
      'tn-fixture-rally',
      'tn-fixture-shadow',
    ]);
    expect(body.data.drills[0]).toMatchObject({
      title: 'Разиграване с партньор',
      tips: [],
      safety: null,
      partner: true,
    });
  });

  it('is cached publicly for an hour, by language', async () => {
    const { res } = await get('TENNIS', '?locale=en');
    expect(res.headers.get('cache-control')).toBe('public, max-age=3600');
    expect(res.headers.get('vary')).toBe('Cookie, Authorization');
    expect(res.headers.get('x-api-version')).toBeTruthy();
  });

  // FOOTBALL5 too: it has no drills of its own, and the app shows FOOTBALL's
  // for it. The server answers for the sport asked, never another one.
  it.each(['PADEL', 'FOOTBALL5'])('200 with no drills for %s, which has none', async (sport) => {
    const { res, body } = await get(sport, '?locale=en');
    expect(res.status).toBe(200);
    expect(body).toEqual({ data: { sport, sports: ['TENNIS', 'FOOTBALL'], drills: [] } });
    expect(res.headers.get('cache-control')).toBe('public, max-age=3600');
  });

  it('400 for a sport this server does not know', async () => {
    const { res, body } = await get('CURLING');
    expect(res.status).toBe(400);
    expect(body.error).toMatchObject({ code: 'BAD_REQUEST', details: { field: 'sport' } });
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });

  it('every answer fits SportDrillsEnvelope, the schema the iOS client decodes', async () => {
    const spec = readSpec();
    for (const sport of ['FOOTBALL', 'TENNIS', 'PADEL']) {
      for (const locale of ['bg', 'en']) {
        const { body } = await get(sport, `?locale=${locale}`);
        expect({ sport, locale, problems: specProblems(spec, ENVELOPE, body) }).toEqual({
          sport,
          locale,
          problems: [],
        });
      }
    }
  });

  it('that check catches a body the client could not decode', async () => {
    const spec = readSpec();
    const { body } = await get('TENNIS', '?locale=en');
    const [rally, shadow] = body.data.drills;
    delete rally.safety;
    shadow.level = 'expert';
    shadow.animation.figures[0].keys[0].racketFront = 'front';
    rally.sources = ['https://example.org'];
    expect(specProblems(spec, ENVELOPE, body)).toEqual([
      '$.data.drills[0].safety is required but missing',
      '$.data.drills[0].sources is not in the schema',
      '$.data.drills[1].level is "expert", not one of easy, medium, hard',
      '$.data.drills[1].animation.figures[0].keys[0].racketFront is string, not boolean',
    ]);
  });

  it('and every limit the spec states: lengths, patterns, counts and ranges', async () => {
    const spec = readSpec();
    const { body } = await get('TENNIS', '?locale=en');
    const [rally, shadow] = body.data.drills;
    rally.id = 'TN_RALLY';
    rally.title = 'R'.repeat(33);
    rally.animation.props[0].x = 'net';
    shadow.minutes = 31;
    shadow.steps = ['Only one.'];
    shadow.animation.figures[0].keys[1].facing = -2;
    expect(specProblems(spec, ENVELOPE, body)).toEqual([
      '$.data.drills[0].id does not match ^[a-z0-9-]{3,48}$',
      '$.data.drills[0].title is 33 characters, more than 32',
      '$.data.drills[0].animation.props[0].x is string, not number',
      '$.data.drills[1].steps holds 1, fewer than 2',
      '$.data.drills[1].minutes is 31, above 30',
      '$.data.drills[1].animation.figures[0].keys[1].facing is -2, below -1',
    ]);
  });
});
