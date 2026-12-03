/**
 * Golden samples of the sampler's edge branches for the iOS port (playerz-ios
 * DrillMotionTests): a turning figure with a far-hand racket, a two-key figure,
 * a layer back to its default, a ball hidden all loop, times outside the loop.
 * The served drills and the contract fixture leave these out.
 *
 *   npx tsx scripts/drills/edges.ts > scripts/drills/fixtures/edges.samples.json
 *
 * Rerun it whenever motion.ts changes, and copy the file to playerz-ios.
 */
import {
  sampleAnimation,
  validateAnimation,
  STANDING_PELVIS_Y,
  type Animation,
  type FigureKey,
} from '../../src/lib/drills/motion';
import { rounded, formatJson } from './content';

const key = (t: number, over: Partial<FigureKey>): FigureKey => ({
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

// Branches the drills and the contract leave out: a figure that turns
// (facing passes through 0, squeezing the far-hand racket and its axis),
// a figure with only two keys, a key whose racket layer is the hand's
// default again after an explicit one, a ball with exactly two keys that is
// hidden for its whole loop but still sampled, and times outside the loop.
const anim: Animation = {
  format: 'playerz-figure/1',
  duration: 3,
  view: [-3, 5],
  surface: 'indoor',
  props: [],
  figures: [
    {
      role: 'player',
      racket: true,
      racketHand: 'far',
      keys: [
        key(0, { x: -1, racket: 40, farUpperArm: 30, farForearm: 70, ease: 'inOut' }),
        key(1.5, {
          x: 0.5,
          facing: -1,
          torso: 12,
          racket: 170,
          farUpperArm: 110,
          farForearm: 140,
          racketFront: true,
          ease: 'out',
        }),
        key(3, { x: -1, racket: 400, farUpperArm: 30, farForearm: 70 }),
      ],
    },
    {
      role: 'partner',
      racket: false,
      keys: [
        key(0, { x: 3, facing: -1, torso: 8, nearThigh: 20, nearShin: -10 }),
        key(3, { x: 3, facing: -1, torso: 8, nearThigh: 20, nearShin: -10 }),
      ],
    },
  ],
  balls: [
    {
      kind: 'tennis',
      keys: [
        { t: 0, x: 1, y: 0.4, arc: 0.8, ease: 'in' },
        { t: 3, x: 1, y: 0.4 },
      ],
    },
    {
      kind: 'football',
      keys: [
        { t: 0, x: 2, y: 0.11, hidden: true },
        { t: 3, x: 2, y: 0.11 },
      ],
    },
  ],
};

const problems = validateAnimation(anim);
if (problems.length) {
  console.error(problems);
  process.exit(1);
}
const ats = [0, 0.375, 0.75, 1.125, 1.5, 1.5 - 1e-6, 2.25, 2.999999, 3, -0.7, 7.3, -6];
const file = {
  format: 'playerz-figure/1',
  note: 'Written by projectZ scripts/drills/edges.ts from src/lib/drills/motion.ts sampleAnimation: the branches the served drills and the contract fixture leave out. Read like the sport files; `at` includes times outside the loop.',
  drills: [
    rounded({
      id: 'edges',
      animation: anim,
      samples: ats.map((at) => ({ at, frame: sampleAnimation(anim, at) })),
    }),
  ],
};
process.stdout.write(`${formatJson(file)}\n`);
