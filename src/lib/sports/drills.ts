import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import type { SportType } from '@prisma/client';

import {
  drillsFileProblems,
  type DrillEquipment,
  type DrillLevel,
  type DrillsFile,
} from '@/lib/drills/content';
import type { Animation } from '@/lib/drills/motion';
import type { Locale } from '@/lib/i18n/locales';
import { logger } from '@/lib/observability/logger';
import { allSports } from '@/lib/sports/registry';

/**
 * A SPORT'S DRILLS, «Упражнения» on «Тренировка» in Профил (owner 2026-12-03).
 *
 * docs/drills.md is the contract. The drills are a file per sport, generated
 * by scripts/drills/build.ts from the texts and the animation scripts:
 *
 *   src/content/drills/<SPORT>.json
 *
 *   { "sport": "FOOTBALL",
 *     "drills": [ { id, partner, level, minutes, equipment,
 *                   bg: { title, goal, steps, tips, safety? }, en: { … },
 *                   sources, animation }, … ] }
 *
 * Served like the facts (src/lib/sports/facts.ts): read from disk once per
 * process, on first use, not bundled; the image carries the directory
 * (Dockerfile), and a drill is a commit and a deploy. A file that breaks a
 * rule is left out and logged, so one bad file hides one sport rather than
 * failing every request; the guardrail `drills` fails the build on it first.
 * The rules are `drillsFileProblems` (src/lib/drills/content.ts), the same
 * code the build holds every drill to, so the build, the guardrail and the
 * running app cannot disagree about a file.
 *
 * A sport without drills has none: its list is empty, not an error, and it is
 * missing from `sports`, the choices the phone offers.
 */

/**
 * The directory the drills live in. `DRILLS_DIR` points a test at a fixture;
 * nothing in a deployment sets it.
 */
export function drillsRoot(): string {
  return process.env.DRILLS_DIR ?? path.join(process.cwd(), 'src', 'content', 'drills');
}

/**
 * Every valid content file in `root`, by sport, in file-name order. A missing
 * directory is none. Synchronous on purpose: it runs once per process, and a
 * reader never sees half a map.
 */
export function loadDrills(
  root: string = drillsRoot(),
  onProblem: (file: string, problems: string[]) => void = () => {},
): ReadonlyMap<SportType, DrillsFile> {
  const all = new Map<SportType, DrillsFile>();
  let files: string[];
  try {
    files = readdirSync(root).filter((f) => f.endsWith('.json'));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return all;
    throw err;
  }
  for (const file of files.sort()) {
    const fileSport = file.replace(/\.json$/, '');
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(path.join(root, file), 'utf8'));
    } catch {
      onProblem(file, ['the file is not valid JSON']);
      continue;
    }
    const problems = drillsFileProblems(raw, fileSport);
    if (problems.length > 0) {
      onProblem(file, problems);
      continue;
    }
    const content = raw as DrillsFile;
    all.set(content.sport, content);
  }
  return all;
}

let loaded: { root: string; drills: ReadonlyMap<SportType, DrillsFile> } | null = null;

/**
 * The drills, read once. Keyed on the directory so a test that points
 * `DRILLS_DIR` elsewhere reads that, not what an earlier test cached.
 */
function drills(): ReadonlyMap<SportType, DrillsFile> {
  const root = drillsRoot();
  if (loaded?.root !== root) {
    loaded = {
      root,
      // One line per bad file, once per process.
      drills: loadDrills(root, (file, problems) =>
        logger.error('drills left out', { component: 'drills', file, problems }),
      ),
    };
  }
  return loaded.drills;
}

/** The sports that have drills, in the sport registry's order: the choices on «Тренировка». */
export function sportsWithDrills(): SportType[] {
  const all = drills();
  return allSports()
    .map((s) => s.key)
    .filter((sport) => all.has(sport));
}

/** One drill in one language, as `GET /sports/{sport}/drills` serves it (OpenAPI `Drill`). */
export interface SportDrill {
  id: string;
  title: string;
  goal: string;
  steps: string[];
  tips: string[];
  /** Null when the drill has no safety note. */
  safety: string | null;
  level: DrillLevel;
  minutes: number;
  equipment: DrillEquipment[];
  partner: boolean;
  /** playerz-figure/1, exactly as the content file holds it: the phone draws it. */
  animation: Animation;
}

/** `GET /sports/{sport}/drills` (OpenAPI `SportDrills`). */
export interface SportDrills {
  sport: SportType;
  /** Every sport with at least one drill, in the sport registry's order. */
  sports: SportType[];
  /** The sport's drills in the file's order; empty for a sport without drills. */
  drills: SportDrill[];
}

/**
 * A sport's drills in `locale`: the texts in that language, everything else
 * as the file has it. `sources` stay on the server: they are for the owner's
 * review, not for the phone.
 */
export function drillsFor(sport: SportType, locale: Locale): SportDrills {
  return {
    sport,
    sports: sportsWithDrills(),
    drills: (drills().get(sport)?.drills ?? []).map((d) => {
      const text = d[locale];
      return {
        id: d.id,
        title: text.title,
        goal: text.goal,
        steps: text.steps,
        // The build always writes `tips`; the rules allow a file without them.
        tips: text.tips ?? [],
        safety: text.safety ?? null,
        level: d.level,
        minutes: d.minutes,
        equipment: d.equipment,
        partner: d.partner,
        animation: d.animation,
      };
    }),
  };
}
