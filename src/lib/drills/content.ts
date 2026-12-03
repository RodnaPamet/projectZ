/**
 * THE DRILL CONTENT RULES (docs/drills.md, "Content file"), as code.
 *
 * One implementation for every reader of a drill. The build
 * (scripts/drills/build.ts) holds each drill to `drillProblems` before it
 * writes `src/content/drills/<SPORT>.json`; the server's loader
 * (src/lib/sports/drills.ts) and the guardrail (tests/guardrails/drills.test.ts)
 * hold each committed file to `drillsFileProblems`, which is `drillProblems`
 * for every drill plus the rules of the file around them. So the build, the
 * guardrail and the running app cannot disagree about a drill.
 *
 * Pure and browser-safe, like motion.ts: no node: imports, no Prisma values,
 * no React. Problems are sentences that name the field, in the facts
 * loader's style.
 */
import type { SportType } from '@prisma/client';

import { RUSSIANISM } from '../i18n/russianism';

import { validateAnimation, type Animation } from './motion';

/**
 * The sports that can have drills, each with the prefix its drill ids start
 * with (docs/drills.md). A sport gets drills by getting a prefix here; its
 * authoring directory is its key in lower case (scripts/drills/content.ts).
 */
export const DRILL_ID_PREFIXES = {
  FOOTBALL: 'fb-',
  TENNIS: 'tn-',
} as const satisfies Partial<Record<SportType, string>>;

/** The drill id prefix of `sport`; undefined for anything that is not a sport with drills. */
export function drillIdPrefix(sport: unknown): string | undefined {
  return typeof sport === 'string' && Object.hasOwn(DRILL_ID_PREFIXES, sport)
    ? DRILL_ID_PREFIXES[sport as keyof typeof DRILL_ID_PREFIXES]
    : undefined;
}

export const LEVELS = ['easy', 'medium', 'hard'] as const;
export type DrillLevel = (typeof LEVELS)[number];
export const EQUIPMENT = [
  'ball',
  'cones',
  'wall',
  'goal',
  'racket',
  'balls',
  'target',
  'ladder',
  'hurdles',
  'net',
] as const;
export type DrillEquipment = (typeof EQUIPMENT)[number];
const ID = /^[a-z0-9-]{3,48}$/;
const MAX = { title: 32, goal: 160, step: 160, tip: 140, safety: 160 } as const;

export type Json = Record<string, unknown>;
export const isObject = (v: unknown): v is Json =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
/** Characters as a reader counts them (code points, not UTF-16 units). */
const length = (s: string) => [...s].length;

export interface DrillText {
  title: string;
  goal: string;
  steps: string[];
  tips: string[];
  safety?: string;
}

export interface Drill {
  id: string;
  partner: boolean;
  level: DrillLevel;
  minutes: number;
  equipment: DrillEquipment[];
  bg: DrillText;
  en: DrillText;
  sources: string[];
  animation: Animation;
}

/** What is wrong with one language of a drill, as sentences. */
function textProblems(raw: unknown, where: string): string[] {
  if (!isObject(raw)) return [`${where} is missing`];
  const problems: string[] = [];
  const text = (field: keyof typeof MAX, value: unknown, at: string, optional = false) => {
    if (value === undefined && optional) return;
    if (typeof value !== 'string' || value.trim() === '') problems.push(`${at} is missing`);
    else if (length(value) > MAX[field]) {
      problems.push(`${at} is ${length(value)} characters; at most ${MAX[field]}`);
    }
  };
  text('title', raw.title, `${where}.title`);
  text('goal', raw.goal, `${where}.goal`);
  if (typeof raw.goal === 'string' && /[.!?]["»”)]?\s+["«„(]?[A-ZА-Я]/u.test(raw.goal)) {
    problems.push(`${where}.goal is more than one sentence`);
  }
  const steps = raw.steps;
  if (!Array.isArray(steps) || steps.length < 2 || steps.length > 5)
    problems.push(`${where}.steps must hold 2 to 5`);
  else steps.forEach((s: unknown, i) => text('step', s, `${where}.steps[${i}]`));
  const tips = raw.tips ?? [];
  if (!Array.isArray(tips) || tips.length > 3) problems.push(`${where}.tips must hold 0 to 3`);
  else tips.forEach((s: unknown, i) => text('tip', s, `${where}.tips[${i}]`));
  text('safety', raw.safety, `${where}.safety`, true);
  for (const field of Object.keys(raw)) {
    if (!['title', 'goal', 'steps', 'tips', 'safety'].includes(field)) {
      problems.push(`${where} has a field the content file does not know: ${field}`);
    }
  }
  return problems;
}

/** Every string of a text, for the letter check. */
function strings(text: unknown): string[] {
  if (!isObject(text)) return [];
  return [
    text.title,
    text.goal,
    text.safety,
    ...(Array.isArray(text.steps) ? text.steps : []),
    ...(Array.isArray(text.tips) ? text.tips : []),
  ].filter((s): s is string => typeof s === 'string');
}

/** What is wrong with one drill of a content file (docs/drills.md, "Content file"), as sentences. */
export function drillProblems(raw: unknown, prefix: string): string[] {
  if (!isObject(raw)) return ['the drill is not a JSON object'];
  const problems: string[] = [];
  const d = raw;
  if (typeof d.id !== 'string' || !ID.test(d.id))
    problems.push(`id must match ${ID}: ${String(d.id)}`);
  else if (!d.id.startsWith(prefix)) problems.push(`id must start ${prefix}: ${d.id}`);
  if (typeof d.partner !== 'boolean') problems.push('partner must be true or false');
  if (!(LEVELS as readonly string[]).includes(d.level as string))
    problems.push(`level is not one of ${LEVELS.join(', ')}: ${String(d.level)}`);
  if (!Number.isInteger(d.minutes) || (d.minutes as number) < 3 || (d.minutes as number) > 30) {
    problems.push(`minutes must be a whole number from 3 to 30: ${String(d.minutes)}`);
  }
  const equipment = d.equipment;
  if (!Array.isArray(equipment) || equipment.length === 0)
    problems.push('equipment must name at least one thing');
  else {
    for (const e of equipment)
      if (!(EQUIPMENT as readonly string[]).includes(e as string))
        problems.push(`equipment has an unknown item: ${String(e)}`);
    if (new Set(equipment).size !== equipment.length)
      problems.push('equipment names an item twice');
  }
  problems.push(...textProblems(d.bg, 'bg'), ...textProblems(d.en, 'en'));
  for (const s of strings(d.bg)) {
    const bad = RUSSIANISM.exec(s);
    if (bad)
      problems.push(`bg has a letter Bulgarian does not use: ${bad[0]} (in «${s.slice(0, 40)}…»)`);
  }
  const bgSteps = isObject(d.bg) && Array.isArray(d.bg.steps) ? d.bg.steps.length : null;
  const enSteps = isObject(d.en) && Array.isArray(d.en.steps) ? d.en.steps.length : null;
  if (bgSteps !== null && enSteps !== null && bgSteps !== enSteps) {
    problems.push(`bg has ${bgSteps} steps and en ${enSteps}; both languages need the same number`);
  }
  const sources = d.sources;
  if (!Array.isArray(sources) || sources.length === 0)
    problems.push('sources must hold at least one page');
  else
    sources.forEach((s: unknown, i) => {
      if (typeof s !== 'string' || !/^https:\/\/\S+$/.test(s))
        problems.push(`sources[${i}] is not an https link`);
    });
  problems.push(
    ...validateAnimation(d.animation, enSteps !== null ? { steps: enSteps } : {}).map(
      (p) => `animation: ${p}`,
    ),
  );
  return problems;
}

// ─── The content file ───────────────────────────────────────────────────

/** A content file, `src/content/drills/<SPORT>.json`, once `drillsFileProblems` passes it. */
export interface DrillsFile {
  sport: SportType;
  drills: Drill[];
}

const FILE_FIELDS = ['sport', 'drills'];
const DRILL_FIELDS = [
  'id',
  'partner',
  'level',
  'minutes',
  'equipment',
  'bg',
  'en',
  'sources',
  'animation',
];

/**
 * What is wrong with a content file, as sentences; empty when it is fine.
 * `fileSport` is the sport its name says (`FOOTBALL` for FOOTBALL.json).
 *
 * The file is `{ "sport", "drills" }`: `sport` a sport with drills and the
 * one the file is named for, `drills` at least one drill, each held to
 * `drillProblems` with the sport's id prefix, the ids unique, and no field
 * the content file does not know (the build writes exactly the doc's shape,
 * so a stray field means a hand edit). A drill's sentences say which drill:
 * `drills[2] (fb-juggling): bg.title is 40 characters; at most 32`.
 */
export function drillsFileProblems(raw: unknown, fileSport?: string): string[] {
  if (!isObject(raw)) return ['the file is not a JSON object'];
  const problems: string[] = [];
  for (const field of Object.keys(raw)) {
    if (!FILE_FIELDS.includes(field)) {
      problems.push(`the file has a field the content file does not know: ${field}`);
    }
  }

  const prefix = drillIdPrefix(raw.sport);
  if (prefix === undefined) {
    problems.push(
      `"sport" is not a sport with drills (${Object.keys(DRILL_ID_PREFIXES).join(', ')}): ${String(raw.sport)}`,
    );
  } else if (fileSport !== undefined && raw.sport !== fileSport) {
    problems.push(`"sport" is ${String(raw.sport)} but the file is named for ${fileSport}`);
  }

  const drills = raw.drills;
  if (!Array.isArray(drills) || drills.length === 0) {
    problems.push('"drills" must hold at least one drill');
    return problems;
  }
  const seen = new Set<string>();
  drills.forEach((d: unknown, i) => {
    const id = isObject(d) && typeof d.id === 'string' ? d.id : null;
    // Without a sport there is no prefix to hold the ids to; every other rule still applies.
    const own = drillProblems(d, prefix ?? '');
    if (isObject(d)) {
      for (const field of Object.keys(d)) {
        if (!DRILL_FIELDS.includes(field)) {
          own.push(`the drill has a field the content file does not know: ${field}`);
        }
      }
    }
    if (id !== null) {
      if (seen.has(id)) own.push('id is not unique in the file');
      seen.add(id);
    }
    const where = id === null ? `drills[${i}]` : `drills[${i}] (${id})`;
    problems.push(...own.map((p) => `${where}: ${p}`));
  });
  return problems;
}
