/** @jest-environment node */

import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { DRILL_ID_PREFIXES, drillProblems, drillsFileProblems } from '@/lib/drills/content';
import { drillsFor, drillsRoot, loadDrills, sportsWithDrills } from '@/lib/sports/drills';

import * as build from '../../../scripts/drills/content';
import { captureLogs } from '../../helpers/capture-logs';

/**
 * The drills loader (owner 2026-12-03): one generated JSON file per sport,
 * read from disk and held to the rules the build holds every drill to
 * (src/lib/drills/content.ts). A file that breaks one is left out and logged,
 * so one bad file hides one sport; a sport with no file has no drills.
 */

const FIXTURES = path.join(process.cwd(), 'tests/fixtures/drills');

interface FixtureText {
  title: string;
  goal: string;
  steps: string[];
  tips?: string[];
  safety?: string;
  [field: string]: unknown;
}
interface FixtureDrill {
  id: string;
  partner: unknown;
  level: string;
  minutes: number;
  equipment: string[];
  bg?: FixtureText;
  en: FixtureText;
  sources: string[];
  animation: Record<string, unknown> & {
    duration: number;
    figures: Array<{ keys: Array<Record<string, unknown>> }>;
  };
  [field: string]: unknown;
}
interface FixtureFile {
  sport: string;
  drills: unknown[];
  [field: string]: unknown;
}

const fixture = (sport: 'FOOTBALL' | 'TENNIS') =>
  JSON.parse(readFileSync(path.join(FIXTURES, `${sport}.json`), 'utf8')) as FixtureFile & {
    drills: FixtureDrill[];
  };

/** A fresh temporary drills directory, removed after `run`. */
function withDir(run: (dir: string) => void) {
  const dir = mkdtempSync(path.join(tmpdir(), 'playerz-drills-'));
  try {
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const previous = process.env.DRILLS_DIR;
afterEach(() => {
  if (previous === undefined) delete process.env.DRILLS_DIR;
  else process.env.DRILLS_DIR = previous;
});

describe('loading', () => {
  it('reads every valid file in the directory, by sport, each drill in the file’s order', () => {
    const all = loadDrills(FIXTURES);
    expect([...all.keys()]).toEqual(['FOOTBALL', 'TENNIS']);
    expect(all.get('TENNIS')!.drills.map((d) => d.id)).toEqual([
      'tn-fixture-rally',
      'tn-fixture-shadow',
    ]);
  });

  it('a missing directory is no drills, not an error', () => {
    expect(loadDrills(path.join(FIXTURES, 'nowhere')).size).toBe(0);
  });

  it('a file that breaks a rule is left out and reported; the others still load', () => {
    withDir((dir) => {
      copyFileSync(path.join(FIXTURES, 'FOOTBALL.json'), path.join(dir, 'FOOTBALL.json'));
      const tennis = fixture('TENNIS');
      tennis.drills[1]!.level = 'expert';
      writeFileSync(path.join(dir, 'TENNIS.json'), JSON.stringify(tennis));
      writeFileSync(path.join(dir, 'PADEL.json'), '{ "sport": "PADEL", ');
      writeFileSync(path.join(dir, 'notes.txt'), 'not a content file');

      const reported: Array<[string, string[]]> = [];
      const all = loadDrills(dir, (file, problems) => reported.push([file, problems]));
      expect([...all.keys()]).toEqual(['FOOTBALL']);
      expect(reported).toEqual([
        ['PADEL.json', ['the file is not valid JSON']],
        [
          'TENNIS.json',
          ['drills[1] (tn-fixture-shadow): level is not one of easy, medium, hard: expert'],
        ],
      ]);
    });
  });

  it('the server logs a file it leaves out, and serves the other sports', () => {
    withDir((dir) => {
      copyFileSync(path.join(FIXTURES, 'TENNIS.json'), path.join(dir, 'TENNIS.json'));
      const football = fixture('FOOTBALL');
      football.sport = 'TENNIS';
      writeFileSync(path.join(dir, 'FOOTBALL.json'), JSON.stringify(football));
      process.env.DRILLS_DIR = dir;

      const logs = captureLogs();
      try {
        expect(drillsFor('FOOTBALL', 'bg').drills).toEqual([]);
        expect(drillsFor('TENNIS', 'bg').drills).toHaveLength(2);
      } finally {
        logs.restore();
      }
      const left = logs.lines
        .map((l) => JSON.parse(l) as Record<string, unknown>)
        .filter((l) => l.msg === 'drills left out');
      // Once per process, not once per request.
      expect(left).toHaveLength(1);
      expect(left[0]).toMatchObject({
        // Pino's error level: a sport has silently lost its drills on the phone.
        level: 50,
        component: 'drills',
        file: 'FOOTBALL.json',
        problems: [
          '"sport" is TENNIS but the file is named for FOOTBALL',
          'drills[0] (fb-fixture-pass): id must start tn-: fb-fixture-pass',
        ],
      });
    });
  });

  it('without DRILLS_DIR it reads the committed directory, src/content/drills', () => {
    delete process.env.DRILLS_DIR;
    expect(drillsRoot()).toBe(path.join(process.cwd(), 'src', 'content', 'drills'));
    // What is in it keeps the rules: tests/guardrails/drills.test.ts.
    expect(sportsWithDrills().length).toBeGreaterThan(0);
  });
});

describe('the rules a content file keeps (docs/drills.md, "Content file")', () => {
  const good = () => fixture('FOOTBALL');
  /** The problems of the football fixture after `change`. */
  const after = (change: (file: FixtureFile & { drills: FixtureDrill[] }) => void) => {
    const file = good();
    change(file);
    return drillsFileProblems(file, 'FOOTBALL');
  };
  const drill = (problem: string) => `drills[0] (fb-fixture-pass): ${problem}`;

  it('the fixtures keep them all, «ьо» included', () => {
    expect(drillsFileProblems(good(), 'FOOTBALL')).toEqual([]);
    const tennis = fixture('TENNIS');
    expect(drillsFileProblems(tennis, 'TENNIS')).toEqual([]);
    expect(tennis.drills[0]!.bg!.title).toContain('партньор');
  });

  it('the build and the server hold a drill to one implementation', () => {
    expect(build.drillProblems).toBe(drillProblems);
    expect(build.SPORTS).toEqual({
      football: { key: 'FOOTBALL', prefix: DRILL_ID_PREFIXES.FOOTBALL },
      tennis: { key: 'TENNIS', prefix: DRILL_ID_PREFIXES.TENNIS },
    });
  });

  describe('the file', () => {
    it('is a JSON object', () => {
      expect(drillsFileProblems(null)).toEqual(['the file is not a JSON object']);
      expect(drillsFileProblems([], 'FOOTBALL')).toEqual(['the file is not a JSON object']);
    });

    it('is for a sport that has drills, the one it is named for', () => {
      expect(drillsFileProblems(good(), 'TENNIS')).toEqual([
        '"sport" is FOOTBALL but the file is named for TENNIS',
      ]);
      // Own keys only: `toString` and `__proto__` are not sports.
      for (const sport of ['CURLING', 'PADEL', 'toString', '__proto__']) {
        expect(after((f) => (f.sport = sport))).toEqual([
          `"sport" is not a sport with drills (FOOTBALL, TENNIS): ${sport}`,
        ]);
      }
    });

    it('holds at least one drill, each an object with an id of its own', () => {
      expect(after((f) => (f.drills = []))).toEqual(['"drills" must hold at least one drill']);
      expect(after((f) => (f.drills = 'none' as never))).toEqual([
        '"drills" must hold at least one drill',
      ]);
      expect(after((f) => f.drills.push(f.drills[0]!))).toEqual([
        'drills[1] (fb-fixture-pass): id is not unique in the file',
      ]);
      expect(after((f) => f.drills.push('a drill' as never))).toEqual([
        'drills[1]: the drill is not a JSON object',
      ]);
    });

    it('carries no field the content file does not know, in the file or a drill', () => {
      expect(after((f) => (f.version = 2))).toEqual([
        'the file has a field the content file does not know: version',
      ]);
      expect(after((f) => (f.drills[0]!.skill = 'pass'))).toEqual([
        drill('the drill has a field the content file does not know: skill'),
      ]);
    });
  });

  describe('each drill', () => {
    it('an id of its sport', () => {
      expect(after((f) => (f.drills[0]!.id = 'FB_PASS'))).toEqual([
        'drills[0] (FB_PASS): id must match /^[a-z0-9-]{3,48}$/: FB_PASS',
      ]);
      expect(after((f) => (f.drills[0]!.id = 'tn-wall-pass'))).toEqual([
        'drills[0] (tn-wall-pass): id must start fb-: tn-wall-pass',
      ]);
    });

    it('partner, level and minutes', () => {
      expect(after((f) => (f.drills[0]!.partner = 'yes'))).toEqual([
        drill('partner must be true or false'),
      ]);
      expect(after((f) => (f.drills[0]!.level = 'expert'))).toEqual([
        drill('level is not one of easy, medium, hard: expert'),
      ]);
      for (const minutes of [2, 31, 7.5]) {
        expect(after((f) => (f.drills[0]!.minutes = minutes))).toEqual([
          drill(`minutes must be a whole number from 3 to 30: ${minutes}`),
        ]);
      }
    });

    it('equipment: at least one known item, none twice', () => {
      expect(after((f) => (f.drills[0]!.equipment = []))).toEqual([
        drill('equipment must name at least one thing'),
      ]);
      expect(after((f) => (f.drills[0]!.equipment = ['ball', 'rope', 'ball']))).toEqual([
        drill('equipment has an unknown item: rope'),
        drill('equipment names an item twice'),
      ]);
    });

    it('both languages, each with a short title and a one-sentence goal', () => {
      expect(after((f) => delete f.drills[0]!.bg)).toEqual([drill('bg is missing')]);
      expect(
        after((f) => {
          f.drills[0]!.bg!.title = 'Подавания с вътрешната част на стъпалото';
          f.drills[0]!.en.title = '  ';
        }),
      ).toEqual([drill('bg.title is 40 characters; at most 32'), drill('en.title is missing')]);
      expect(
        after((f) => {
          f.drills[0]!.bg!.goal = 'Подай. После спри.';
          f.drills[0]!.en.goal = 'Pass. Then pass again.';
        }),
      ).toEqual([
        drill('bg.goal is more than one sentence'),
        drill('en.goal is more than one sentence'),
      ]);
      expect(after((f) => (f.drills[0]!.en.goal = 'a'.repeat(161)))).toEqual([
        drill('en.goal is 161 characters; at most 160'),
      ]);
    });

    it('2 to 5 short steps, as many in each language', () => {
      expect(after((f) => (f.drills[0]!.bg!.steps = ['Само една.']))).toEqual([
        drill('bg.steps must hold 2 to 5'),
        drill('bg has 1 steps and en 3; both languages need the same number'),
      ]);
      expect(after((f) => (f.drills[0]!.en.steps[1] = 'b'.repeat(161)))).toEqual([
        drill('en.steps[1] is 161 characters; at most 160'),
      ]);
    });

    it('0 to 3 short tips, which may be left out, and a short safety note', () => {
      expect(
        after((f) => {
          f.drills[0]!.bg!.tips = ['а', 'б', 'в', 'г'];
          f.drills[0]!.en.tips = ['c'.repeat(141)];
        }),
      ).toEqual([
        drill('bg.tips must hold 0 to 3'),
        drill('en.tips[0] is 141 characters; at most 140'),
      ]);
      expect(
        after((f) => {
          delete f.drills[0]!.bg!.tips;
          delete f.drills[0]!.en.tips;
        }),
      ).toEqual([]);
      expect(
        after((f) => {
          f.drills[0]!.bg!.safety = 'д'.repeat(161);
          f.drills[0]!.en.safety = '';
        }),
      ).toEqual([drill('bg.safety is 161 characters; at most 160'), drill('en.safety is missing')]);
    });

    it('no text field the content file does not know', () => {
      expect(after((f) => (f.drills[0]!.en.note = 'x'))).toEqual([
        drill('en has a field the content file does not know: note'),
      ]);
    });

    it('no letter Bulgarian does not use, in either case', () => {
      expect(
        after((f) => {
          f.drills[0]!.bg!.tips = ['Это не так.'];
          f.drills[0]!.bg!.safety = 'Голяма любовь.';
        }),
      ).toEqual([
        drill('bg has a letter Bulgarian does not use: ь (in «Голяма любовь.…»)'),
        drill('bg has a letter Bulgarian does not use: Э (in «Это не так.…»)'),
      ]);
    });

    it('at least one https source', () => {
      expect(after((f) => (f.drills[0]!.sources = []))).toEqual([
        drill('sources must hold at least one page'),
      ]);
      expect(
        after((f) => (f.drills[0]!.sources = ['http://example.org/x', 'https://example.org/y'])),
      ).toEqual([drill('sources[0] is not an https link')]);
    });

    it('a valid playerz-figure/1 animation whose cues point at its steps', () => {
      expect(after((f) => (f.drills[0]!.animation.duration = 2))).toEqual([
        drill('animation: "duration" must be 3 to 12 seconds: 2'),
      ]);
      expect(after((f) => (f.drills[0]!.animation.figures[0]!.keys[0]!.tosro = 4))).toEqual([
        drill('animation: figures[0].keys[0] has a field the format does not know: tosro'),
      ]);
      expect(after((f) => (f.drills[0]!.en.steps = ['One.', 'Two.']))).toEqual([
        drill('bg has 3 steps and en 2; both languages need the same number'),
        drill('animation: cues[2].step is 2, but the drill has 2 steps'),
      ]);
    });
  });
});

describe('drillsFor', () => {
  beforeEach(() => {
    process.env.DRILLS_DIR = FIXTURES;
  });

  it('answers a sport’s drills in the language asked, in the file’s order', () => {
    const tennis = fixture('TENNIS');
    const en = drillsFor('TENNIS', 'en');
    expect(en.sport).toBe('TENNIS');
    expect(en.drills.map((d) => d.title)).toEqual(['Rally with a partner', 'Shadow swing']);
    expect(en.drills[0]).toEqual({
      id: 'tn-fixture-rally',
      title: 'Rally with a partner',
      goal: 'Hit the ball over the net to your partner.',
      steps: ['Stand on either side of the net.', 'Hit the ball to each other without rushing.'],
      tips: [],
      safety: null,
      level: 'medium',
      minutes: 15,
      equipment: ['racket', 'balls', 'net'],
      partner: true,
      animation: tennis.drills[0]!.animation,
    });

    const bg = drillsFor('TENNIS', 'bg');
    expect(bg.drills[1]).toEqual({
      id: 'tn-fixture-shadow',
      title: 'Удар без топка',
      goal: 'Упражнявай замаха на форхенда без топка.',
      steps: ['Застани в готова позиция.', 'Замахни назад и напред бавно.', 'Повтори 20 пъти.'],
      tips: ['Дишай спокойно.', 'Гледай напред.'],
      safety: 'Внимавай да няма хора около теб.',
      level: 'hard',
      minutes: 5,
      equipment: ['racket'],
      partner: false,
      animation: tennis.drills[1]!.animation,
    });
  });

  it('serves the API’s fields in its order, and keeps the sources and the other language', () => {
    expect(Object.keys(drillsFor('FOOTBALL', 'bg').drills[0]!)).toEqual([
      'id',
      'title',
      'goal',
      'steps',
      'tips',
      'safety',
      'level',
      'minutes',
      'equipment',
      'partner',
      'animation',
    ]);
  });

  it('offers every sport with drills in the registry’s order, not the files’', () => {
    expect([...loadDrills(FIXTURES).keys()]).toEqual(['FOOTBALL', 'TENNIS']);
    expect(sportsWithDrills()).toEqual(['TENNIS', 'FOOTBALL']);
    expect(drillsFor('FOOTBALL', 'en').sports).toEqual(['TENNIS', 'FOOTBALL']);
  });

  it('a sport without drills has an empty list, and is not offered', () => {
    expect(drillsFor('PADEL', 'bg')).toEqual({
      sport: 'PADEL',
      sports: ['TENNIS', 'FOOTBALL'],
      drills: [],
    });
  });

  it('a file without tips serves an empty list', () => {
    withDir((dir) => {
      const football = fixture('FOOTBALL');
      delete football.drills[0]!.bg!.tips;
      delete football.drills[0]!.en.tips;
      writeFileSync(path.join(dir, 'FOOTBALL.json'), JSON.stringify(football));
      process.env.DRILLS_DIR = dir;
      expect(drillsFor('FOOTBALL', 'en').drills[0]!.tips).toEqual([]);
      expect(drillsFor('FOOTBALL', 'en').sports).toEqual(['FOOTBALL']);
    });
  });
});
