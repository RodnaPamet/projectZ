/**
 * The content build's helpers, shared by build.ts and its tests:
 * `contentText` shapes a text as the content file carries it; `formatJson`
 * writes the content file and the fixtures; `goldenSamples` is what the iOS
 * port checks itself against.
 *
 * The content rules themselves (`drillProblems`, the levels, the equipment,
 * each sport's id prefix) live in src/lib/drills/content.ts, where the
 * server's loader and the guardrail use the same code; they are re-exported
 * here, so build.ts and the toolkit tests read them as before.
 */
import {
  DRILL_ID_PREFIXES,
  EQUIPMENT,
  LEVELS,
  drillProblems,
  isObject,
  type Drill,
  type DrillText,
  type Json,
} from '../../src/lib/drills/content';
import {
  STANDING_PELVIS_Y,
  sampleAnimation,
  type Animation,
  type FigureKey,
} from '../../src/lib/drills/motion';

export { EQUIPMENT, LEVELS, drillProblems, isObject };
export type { Drill, DrillText, Json };

/**
 * Each sport with drills, by its authoring directory (the sport key in lower
 * case): its content key and its id prefix (src/lib/drills/content.ts).
 */
export const SPORTS: Record<string, { key: string; prefix: string }> = Object.fromEntries(
  Object.entries(DRILL_ID_PREFIXES).map(([key, prefix]) => [key.toLowerCase(), { key, prefix }]),
);

/** A text as the content file carries it: the doc's fields, in the doc's order. */
export function contentText(raw: Json): DrillText {
  const t: DrillText = {
    title: raw.title as string,
    goal: raw.goal as string,
    steps: raw.steps as string[],
    tips: (raw.tips as string[] | undefined) ?? [],
  };
  if (raw.safety !== undefined) t.safety = raw.safety as string;
  return t;
}

// ─── Rounding and writing ───────────────────────────────────────────────

/** Every number rounded to 1e-6 (−0 written as 0). */
export function rounded<T>(value: T): T {
  if (typeof value === 'number') {
    const r = Math.round(value * 1e6) / 1e6;
    return (r === 0 ? 0 : r) as T;
  }
  if (Array.isArray(value)) return value.map(rounded) as T;
  if (isObject(value))
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rounded(v)])) as T;
  return value;
}

const primitive = (v: unknown) => v === null || typeof v !== 'object';
const short = (v: unknown) => typeof v !== 'string' || v.length <= 40;
/** Flat: a primitive, or a list of short primitives (a point, a view, the equipment). */
const flat = (v: unknown) =>
  (primitive(v) && short(v)) || (Array.isArray(v) && v.every((x) => primitive(x) && short(x)));

/**
 * JSON with two-space indentation, except that a list of short primitives and
 * an object of flat values (a key, a point, a prop) stay on one line: a
 * figure key is one line, not twenty.
 */
export function formatJson(value: unknown, indent = ''): string {
  if (primitive(value)) return JSON.stringify(value);
  const inner = `${indent}  `;
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    if (flat(value)) return `[${value.map((v) => JSON.stringify(v)).join(', ')}]`;
    return `[\n${value.map((v) => inner + formatJson(v, inner)).join(',\n')}\n${indent}]`;
  }
  const entries = Object.entries(value as Json).filter(([, v]) => v !== undefined);
  if (entries.length === 0) return '{}';
  if (entries.every(([, v]) => flat(v))) {
    return `{ ${entries.map(([k, v]) => `${JSON.stringify(k)}: ${formatJson(v)}`).join(', ')} }`;
  }
  return `{\n${entries.map(([k, v]) => `${inner}${JSON.stringify(k)}: ${formatJson(v, inner)}`).join(',\n')}\n${indent}}`;
}

/**
 * The golden samples of one drill: sampleAnimation at k·d/8 (k = 0…8) and at
 * 0.37·d. Each time is rounded to 1e-6 FIRST and the frame sampled at the
 * rounded time, so a port that reads `at` from the file samples exactly the
 * instant the frame shows (a ball's `visible` jumps at a key: a time a hair
 * either side of one would disagree). Pass the animation exactly as the file
 * holds it (rounded), for the same reason.
 */
export function goldenSamples(anim: Animation) {
  const times = [
    ...Array.from({ length: 9 }, (_, k) => (k * anim.duration) / 8),
    0.37 * anim.duration,
  ].map((at) => rounded(at));
  return times.map((at) => ({ at, frame: sampleAnimation(anim, at) }));
}

// ─── The contract fixture ───────────────────────────────────────────────

/** A key standing straight, feet flat, arms down: the base of the contract animation. */
const standing = (t: number, over: Partial<FigureKey>): FigureKey => ({
  t,
  x: 0,
  y: STANDING_PELVIS_Y,
  facing: 1,
  torso: 0,
  head: 0,
  nearUpperArm: 0,
  nearForearm: 0,
  farUpperArm: 0,
  farForearm: 0,
  nearThigh: 0,
  nearShin: 0,
  nearFoot: 90,
  farThigh: 0,
  farShin: 0,
  farFoot: 90,
  ...over,
});

/**
 * Not a drill: an animation that exercises the rules a port gets wrong most
 * easily, so its golden samples check them whatever drills exist (build.ts
 * writes them to fixtures/contract.samples.json). A player with a near-hand
 * racket and a partner facing left with a far-hand one; keys that switch the
 * racket's layer, two of them exactly at sample times (1 = 2·d/8 and
 * 1.48 = 0.37·d), where the segment that STARTS there decides; every easing;
 * angles past a whole turn; a tennis ball hidden for a segment and flying an
 * arc; a football rolling; a poster.
 */
export function contractAnimation(): Animation {
  const arms = { nearUpperArm: 40, nearForearm: 100, farUpperArm: -30, farForearm: 20 };
  return {
    format: 'playerz-figure/1',
    duration: 4,
    poster: 1.25,
    view: [-1, 7],
    surface: 'hard',
    props: [{ kind: 'net', x: 3 }],
    figures: [
      {
        role: 'player',
        racket: true,
        keys: [
          standing(0, { ...arms, racket: 90, ease: 'in' }),
          standing(1, { ...arms, x: 0.4, torso: 10, racket: 200, racketFront: false, ease: 'out' }),
          standing(2, { ...arms, x: 0.6, nearUpperArm: 130, racket: 330, ease: 'inOut' }),
          standing(3, { ...arms, x: 0.2, racket: 400, racketFront: true }),
          standing(4, { ...arms, racket: 450 }),
        ],
      },
      {
        role: 'partner',
        racket: true,
        racketHand: 'far',
        keys: [
          standing(0, { ...arms, x: 6, facing: -1, racket: 120, ease: 'inOut' }),
          standing(0.5, {
            ...arms,
            x: 5.8,
            facing: -1,
            farUpperArm: 60,
            racket: 60,
            racketFront: true,
          }),
          standing(1.48, {
            ...arms,
            x: 5.6,
            facing: -1,
            farUpperArm: 80,
            racket: -20,
            ease: 'out',
          }),
          standing(4, { ...arms, x: 6, facing: -1, racket: 120 }),
        ],
      },
    ],
    balls: [
      {
        kind: 'tennis',
        keys: [
          { t: 0, x: 1, y: 0.065, arc: 1.2, ease: 'out' },
          { t: 1.5, x: 4.5, y: 0.065, hidden: true },
          { t: 2.5, x: 2, y: 1 },
          { t: 4, x: 1, y: 0.065 },
        ],
      },
      {
        kind: 'football',
        keys: [
          { t: 0, x: 0.5, y: 0.11, ease: 'inOut' },
          { t: 2, x: 1.5, y: 0.11 },
          { t: 4, x: 0.5, y: 0.11 },
        ],
      },
    ],
  };
}
