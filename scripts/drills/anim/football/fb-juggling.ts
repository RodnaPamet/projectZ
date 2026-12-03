/**
 * fb-juggling: kick, bounce, kick, the feet taking turns.
 *
 * The player faces right; the ball goes straight up and down 0.63 m in front
 * of the pelvis (about 0.45 m in front of the body). It falls from waist
 * height, bounces, and as it tops out after the bounce, just below the knee,
 * the foot is under it: level, ankle locked, laces flat under the ball, and
 * the knee lifts it straight back up to the waist. A short lift after the
 * touch, then the foot drops back beside the other one, and the other foot
 * takes the next touch. Four touches a loop, near, far, near, far.
 *
 * The foot cannot be under the ball while it bounces, so it waits low behind
 * the ball's line as it lands, then comes forward under it and lifts: the
 * shin leans 12° forward at the touch, which keeps the knee out of the
 * ball's way as it rises (ik.ts `ballAt` 'laces' puts the ball nearer the
 * ankle; here it sits on the forefoot, 0.145 along the foot).
 *
 * The ball: from the touch at 0.40 m to the top at 1.00 m and back down; the
 * grass keeps 57 % of its speed at the bounce, which tops it out at the
 * touch. That cycle is 1.02 s, played in real time: four touches make the
 * 4.08 s loop.
 *
 * Timing (sheet.ts fb-juggling --speeds): the foot lifts off and comes
 * forward unhurried, waits behind the ball as it bounces, then accelerates
 * so it is fastest at the touch; the return to the grass is slower.
 *
 * The view is 4.2 m (the brief's 4.5 m, a little tighter). Deviations from
 * the brief: the touch is at the top of the bounce, about 0.25 s after it,
 * not 0.1 s (a foot must come under the ball from behind); the loop opens in
 * the stance with the ball falling. The poster is the first touch. The cues
 * show step 2 throughout (kick, bounce, kick).
 */
import { BALL_RADIUS, type Point } from '../../../../src/lib/drills/motion';
import { ankle, legTo, swapSides, toeDown } from '../../ik';
import { G, drill, type Pose } from '../../kit';

const R = BALL_RADIUS.football;
/** Ball centre at the touch (shin height, the top of the bounce) and at the top (waist). */
const KICK_Y = 0.4;
const TOP_Y = 1.0;
/** The grass keeps this much of the ball's speed at a bounce: the bounce tops out at the touch. */
const E = Math.sqrt((KICK_Y - R) / (TOP_Y - R));

// One real cycle: kick → top → bounce → back up to the kick height.
const vOut = Math.sqrt(2 * G * (TOP_Y - KICK_Y));
const tUp = vOut / G;
const vLand = Math.sqrt(2 * G * (TOP_Y - R));
const tDown = vLand / G;
const vBounce = E * vLand;
const vIn = Math.sqrt(Math.max(0, vBounce * vBounce - 2 * G * (KICK_Y - R)));
const tRise = (vBounce - vIn) / G;
const REAL = tUp + tDown + tRise;
/** One touch per cycle, four a loop: the real cycle rounded to 0.01 s (a 0.1 % slow motion). */
const PERIOD = Math.round(REAL * 100) / 100;
const SLOW = PERIOD / REAL;
const D = 4 * PERIOD;

const UP = tUp * SLOW;
const RISE = tRise * SLOW;

/** The standing pelvis. */
const HIP_Y = 0.868;
/** Where the laces meet the ball: along the foot from the ankle, toward the toes. */
const LACES = 0.145;
/** The touch: the foot level, the shin leaning a little forward, so the knee stays behind the ball's line. */
const KICK_ANKLE: Point = (() => {
  const shin = (12 * Math.PI) / 180;
  const ay = KICK_Y - (0.04 + R);
  const rise = HIP_Y - ay - 0.43 * Math.cos(shin);
  const kneeX = Math.sqrt(0.44 * 0.44 - rise * rise);
  return [kneeX + 0.43 * Math.sin(shin), ay];
})();
/** The ball's line: straight up and down over the laces. */
const BX = KICK_ANKLE[0] + LACES;
const BALL_KICK: Point = [BX, KICK_Y];

const d = drill({ duration: D, view: [-1.75, 2.45], surface: 'grass', slow: SLOW });

function body(y: number, angles: Partial<Pose>): Pose {
  return {
    x: 0,
    y,
    facing: 1,
    torso: 5,
    head: 30,
    nearUpperArm: 4,
    nearForearm: 56,
    farUpperArm: 4,
    farForearm: 56,
    nearThigh: 0,
    nearShin: 0,
    nearFoot: 90,
    farThigh: 0,
    farShin: 0,
    farFoot: 90,
    ...angles,
  };
}

/** Both feet stand side by side, toes here. */
const TOE = 0.19;

// Between kicks: both feet down, on the balls of the feet, knees soft.
let stance = body(0.872, {});
stance = toeDown(stance, 'near', TOE, 80);
stance = toeDown(stance, 'far', TOE, 80);

/** A pose of the near kick: the far foot standing on its toe, the arms out for balance. */
function standing(angles: Partial<Pose>): Pose {
  return toeDown(body(HIP_Y, angles), 'far', TOE, 78);
}

// The bounce: the near foot off the grass, low, its toe just behind the ball.
let chamber = standing({
  head: 33,
  nearUpperArm: -6,
  nearForearm: 46,
  farUpperArm: 14,
  farForearm: 66,
});
chamber = ankle(legTo({ ...chamber, nearFoot: 86 }, 'near', [BX - 0.34, 0.09]), 'near', 98);

/**
 * The foot on its way in, level: the ankle at `ankle` (x behind the ball's
 * line), the arms `s` of the way from the bounce to the touch.
 */
function approach(ankle: Point, s: number): Pose {
  const pose = standing({
    head: 33 - 3 * s,
    nearUpperArm: -6 - 4 * s,
    nearForearm: 46 - 4 * s,
    farUpperArm: 14 + 4 * s,
    farForearm: 66 + 4 * s,
  });
  return legTo({ ...pose, nearFoot: 90 }, 'near', ankle);
}
// As the ball rises off the bounce the foot slides in under its line, low;
// as it tops out the foot is under it, and the last stretch is straight up:
// the knee lifts the foot into the ball (2 m/s up at the touch, so the ball
// leaves at 3.4 m/s), not a swing from behind.
const slide = approach([BX - 0.21, 0.125], 0.5);
const under = approach([BX - 0.165, 0.175], 0.8);
const lifting = approach([BX - 0.155, 0.205], 0.9);

// The touch: laces under the ball near the top of its bounce, foot level, ankle locked.
let kick = standing({
  head: 30,
  nearUpperArm: -10,
  nearForearm: 42,
  farUpperArm: 18,
  farForearm: 70,
});
kick = legTo({ ...kick, nearFoot: 90 }, 'near', KICK_ANKLE);

// A short lift after it, the foot slowing as it rises a few centimetres
// under the ball; the knee stays well behind the ball's line.
const follow = legTo(
  {
    ...standing({ head: 27, nearUpperArm: -8, nearForearm: 44, farUpperArm: 16, farForearm: 68 }),
    nearFoot: 92,
  },
  'near',
  [BX - 0.14, 0.31],
);

// One kick a period, the feet taking turns. A cycle starts and ends in the
// stance, both feet down: the foot that kicked lands as the other loads.
const p = d.player();
const kicks = Math.round(D / PERIOD);
/** Loop time of the first kick; the others follow a period apart. */
const T0 = 0.45;
p.at(0, stance);
for (let k = 0; k < kicks; k++) {
  const tk = T0 + k * PERIOD;
  const s = (pose: Pose) => (k % 2 === 0 ? pose : swapSides(pose));
  // The foot's own arc eases in and out (kit.ts placeFoot): the body's move is
  // linear. From the bounce the kicking foot follows a written path (the
  // standing leg does not move, so nothing drifts), quickest at the touch.
  p.move(tk - RISE, s(chamber), { keys: 3, lift: 0.03, ease: 'linear' })
    .at(tk - 0.12, s(slide))
    .at(tk - 0.05, s(under))
    .at(tk - 0.025, s(lifting))
    .at(tk, s(kick), 'out')
    .at(tk + 0.06, s(follow))
    .move(tk + PERIOD - T0, s(stance), { keys: 3, lift: 0.04, ease: 'linear' });
}

// ── The ball ──
const b = d.ball('football');
const g = d.gravity;
// At 0 the ball is falling from the last kick's top toward its bounce.
const sinceTop = D - (T0 + (kicks - 1) * PERIOD + UP);
const START: Point = [BX, TOP_Y - (g * sinceTop * sinceTop) / 2];
b.at(0, START);
for (let k = 0; k < kicks; k++) {
  const tk = T0 + k * PERIOD;
  b.bounce(tk - RISE, BX)
    .fly(tk, BALL_KICK)
    .fly(tk + UP, [BX, TOP_Y]);
}
b.fly(D, START);

d.cue(0, 1);
d.poster(T0);

export default d.build();
