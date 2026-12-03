/**
 * tn-mini-tennis: a soft rally across the net, a split step at every hit.
 *
 * The player (left, facing right) and the partner (right, facing left, both
 * right-handed: the partner's racket is in the far hand) rally with short,
 * easy forehands from their service lines. Every 1.5 s one of them hits,
 * low to high, and the other is in the air in a small split step at that
 * very moment; they land wide and low, turn as the ball crosses the net,
 * take the racket back as it bounces, and meet it at waist height just
 * after the top of its bounce; then they finish, recover to the ready
 * position and split again as the other one hits.
 *
 * Framing: the brief's 15.5 m (6.4 m from the net to each service line) is
 * too wide for two figures on the card. The drawn court is compressed to
 * 10.1 m: each player hits 3.1 m from the net (5.9 m real) and stands on a
 * service line drawn 4.2 m from it. The flights are true parabolas under
 * real gravity for the distances drawn: the ball leaves the strings at
 * about 40°, peaks at 1.84 m, crosses the net 0.48 m above the tape (the
 * brief: 0.9), bounces 1.33 m into the box (2.2 real) and is met at 1.05 m,
 * just after the top of its bounce; the bounce keeps 75 % of the vertical
 * and 80 % of the horizontal speed.
 *
 * Timing: 1.5 s a shot, a 3 s loop (the brief: 2 s a shot). On the drawn
 * court a 2 s shot has to climb to 2.4 m at almost 60°, a lob; 1.5 s is
 * the brisk, easy rhythm of a mini-tennis rally, and the ball then flies
 * the arc it really flies over a net. No slow motion.
 *
 * Both players run the same stroke cycle, the partner's mirrored (a
 * right-hander facing left) and shifted by half the loop, so the rally is
 * symmetric and seamless. The racket circles once per stroke, so its angle
 * grows by 360° over the loop. The partner's forehand is on the far side of
 * the body and drawn behind it (60 %), as the format draws a right-handed
 * partner's racket. The finish is compact: a short, easy swing.
 *
 * The split step is an 8 cm hop (0.25 s in the air), with a dip before it
 * and a low, wide landing, so it reads on the card at this framing. The
 * poster is the player's contact, the partner in the air.
 */
import { BALL_RADIUS, type Point } from '../../../../src/lib/drills/motion';
import { armTo, groundFoot, legTo, racketTo, swapSides, sweetSpot, toeDown } from '../../ik';
import { G, drill, mix, type MoveOptions, type Pose } from '../../kit';
import { forehandContact, forehandFinish, tennisReady } from '../../poses';

const D = 3;
/** Half the loop: one shot. */
const HALF = D / 2;
const R = BALL_RADIUS.tennis;
/** Where each player meets the ball: this far from the net, this high. */
const L = 3.1;
const HIT_Y = 1.05;
/** Where each player stands, ready, on the service line drawn this far from the net. */
const LINE = 4.2;

const d = drill({ duration: D, view: [-5.05, 5.05], surface: 'hard' });
d.prop({ kind: 'net', x: 0 });
d.prop({ kind: 'line', x: -LINE - 0.025, x2: -LINE + 0.025 });
d.prop({ kind: 'line', x: LINE - 0.025, x2: LINE + 0.025 });

// ── The ball: one shot solved, the other its mirror ──
// T1 to the bounce, so the ball comes down through HIT_Y after the top of
// its bounce at T2 = HALF − T1.
function arrive(T1: number) {
  const T2 = HALF - T1;
  const vy0 = (R - HIT_Y + (G * T1 * T1) / 2) / T1;
  const up = -0.75 * (vy0 - G * T1);
  return { y: R + up * T2 - (G * T2 * T2) / 2, up, T2 };
}
let T1 = 0.8;
for (let t = 0.6; t < HALF - 0.2; t += 0.0005) {
  const a = arrive(t);
  const b = arrive(t + 0.0005);
  if ((a.y - HIT_Y) * (b.y - HIT_Y) <= 0 && a.T2 > a.up / G) {
    T1 = t + (0.0005 * (HIT_Y - a.y)) / (b.y - a.y);
    break;
  }
}
const T2 = HALF - T1;
// Horizontally: vx·T1 = L + B to the bounce, 0.8·vx·T2 = L − B after it.
const B = (L * (T1 - 0.8 * T2)) / (T1 + 0.8 * T2);

// ── The player's stroke cycle, τ seconds after their own contact ──
const X0 = -LINE; // ready, on the service line
const NEAR = X0 - 0.1; // the back (near) foot
const NEAR_TOE = NEAR + 0.17;
const FAR_READY = X0 + 0.08;
const FAR_STEP = X0 + 0.44; // the front (far) foot steps in for the forehand

/** One more turn of the racket. */
const turned = (pose: Pose, turns = 1): Pose => ({ ...pose, racket: pose.racket! + 360 * turns });

/** Ready, racket in front in both hands, on the balls of the feet. */
function ready(x: number, y: number, heels: number): Pose {
  let p = { ...tennisReady(x, { near: NEAR, far: FAR_READY }), y };
  p = toeDown(toeDown(p, 'near', NEAR_TOE, heels), 'far', FAR_READY + 0.17, heels);
  p = racketTo(p, [x + 0.66, 1.2 + (y - 0.79)], 128);
  return armTo(p, 'far', [x + 0.42, 1.02 + (y - 0.79)]);
}

// The contact: in front of the front foot at waist height, arm long.
const CONTACT: Point = [-L, HIT_Y];
let contact = forehandContact(X0 + 0.14, { near: NEAR_TOE, far: FAR_STEP });
contact = racketTo(contact, CONTACT, 94);
contact = armTo(contact, 'far', [contact.x + 0.26, 1.18]);

// A compact finish over the far shoulder: a short, easy swing.
let finish = forehandFinish(X0 + 0.2, { near: NEAR_TOE, far: FAR_STEP });
finish = toeDown(finish, 'near', NEAR_TOE, 44);
// The hand stays up in front of the shoulder, the racket over it.
finish = racketTo(finish, [finish.x - 0.06, 2.0], 214);

// Back to ready: the front foot steps back, the racket comes over the top to the front.
const recover = turned(ready(X0, 0.79, 82), 0);

// The split step: a dip, the push, an 8 cm hop at the other's contact, a wide low landing.
const HOP = 0.08;
const AIR = Math.sqrt((8 * HOP) / G);
const dip = ready(X0 + 0.01, 0.74, 80);
let push: Pose = { ...ready(X0 + 0.02, 0.85, 56) };
const LAND_NEAR = NEAR;
const LAND_FAR = FAR_READY + 0.07;
let top: Pose = { ...push, y: 0.85 + HOP };
top = legTo(top, 'near', [(NEAR + LAND_NEAR) / 2 + 0.01, 0.04 + HOP + 0.07]);
top = legTo(top, 'far', [(FAR_READY + LAND_FAR) / 2 + 0.01, 0.04 + HOP + 0.07]);
// The feet a little pointed, inside what the ankles bend.
const airFoot = (shin: number) => Math.min(shin + 125, Math.max(shin + 30, 78));
top = { ...top, nearFoot: airFoot(top.nearShin), farFoot: airFoot(top.farShin) };
top = racketTo(top, [top.x + 0.66, 1.26], 128);
top = armTo(top, 'far', [top.x + 0.42, 1.08]);
let touch: Pose = { ...push, y: 0.85 };
touch = toeDown(touch, 'near', LAND_NEAR + 0.17, 64);
touch = toeDown(touch, 'far', LAND_FAR + 0.17, 64);
let land: Pose = { ...ready(X0 + 0.02, 0.735, 76) };
land = toeDown(land, 'near', LAND_NEAR + 0.17, 76);
land = toeDown(land, 'far', LAND_FAR + 0.17, 76);
push = racketTo(push, [push.x + 0.66, 1.26], 128);

// The turn, in two halves so the racket never sweeps across the face: up in
// front in both hands, then back past the hip pointing back and up, the
// free hand pointing at the ball.
let unitUp: Pose = { ...land, x: X0 + 0.01, y: 0.78, torso: 12, head: 5 };
unitUp = toeDown(unitUp, 'near', NEAR_TOE, 82);
unitUp = toeDown(unitUp, 'far', LAND_FAR + 0.17, 78);
unitUp = racketTo(unitUp, [unitUp.x + 0.42, 1.48], 186);
unitUp = armTo(unitUp, 'far', [unitUp.x + 0.36, 1.2]);
let unit: Pose = { ...unitUp, x: X0 - 0.01, y: 0.79, torso: 9, head: 5 };
unit = toeDown(unit, 'near', NEAR_TOE, 84);
unit = toeDown(unit, 'far', LAND_FAR + 0.17, 72);
unit = racketTo(unit, [unit.x - 0.56, 1.24], 240);
unit = armTo(unit, 'far', [unit.x + 0.42, 1.22]);

// Loaded: the front foot has stepped in, the racket head dropped behind and
// below the ball, which is coming up off its bounce.
let loaded: Pose = { ...unit, x: X0 + 0.04, y: 0.775, torso: 9, head: 8 };
loaded = toeDown(loaded, 'near', NEAR_TOE, 86);
loaded = groundFoot(loaded, 'far', FAR_STEP);
loaded = racketTo(loaded, [loaded.x - 0.5, 0.84], 298);
loaded = armTo(loaded, 'far', [loaded.x + 0.44, 1.2]);
let slot: Pose = { ...loaded, x: X0 + 0.08, y: 0.78, torso: 8, head: 9 };
slot = toeDown(slot, 'near', NEAR_TOE, 80);
slot = groundFoot(slot, 'far', FAR_STEP);
slot = racketTo(slot, [slot.x - 0.3, 0.62], 336);
slot = armTo(slot, 'far', [slot.x + 0.34, 1.14]);
const contactT = turned(contact);
let pre = mix(slot, contactT, 0.7);
pre = toeDown(pre, 'near', NEAR_TOE, 66);
pre = groundFoot(pre, 'far', FAR_STEP);
pre = racketTo(pre, [CONTACT[0] - 0.32, CONTACT[1] - 0.22], 424);

// ── The forward swing: from rest, accelerating all the way to the ball ──
const SWING = 0.45;
const swingPoses = [loaded, slot, pre, contactT];
const swingHeels = [86, 80, 66, 58];
const knots = swingPoses.map((q) => sweetSpot(q));
function curve(i: number, u: number): Point {
  const p0 = knots[Math.max(0, i - 1)]!;
  const p1 = knots[i]!;
  const p2 = knots[i + 1]!;
  const p3 = knots[Math.min(knots.length - 1, i + 2)]!;
  const c = (a: number, b: number, c2: number, d2: number) =>
    0.5 *
    (2 * b +
      (-a + c2) * u +
      (2 * a - 5 * b + 4 * c2 - d2) * u * u +
      (-a + 3 * b - 3 * c2 + d2) * u * u * u);
  return [c(p0[0], p1[0], p2[0], p3[0]), c(p0[1], p1[1], p2[1], p3[1])];
}
const lengths: Array<[number, number, number]> = [[0, 0, 0]];
for (let i = 0; i < knots.length - 1; i++) {
  for (let k = 1; k <= 60; k++) {
    const before = lengths[lengths.length - 1]![2];
    const a = curve(i, (k - 1) / 60);
    const b2 = curve(i, k / 60);
    lengths.push([i, k / 60, before + Math.hypot(b2[0] - a[0], b2[1] - a[1])]);
  }
}
const total = lengths[lengths.length - 1]![2];
function swingAt(f: number): Pose {
  const want = f * total;
  const [i, u] = lengths.find((l) => l[2] >= want - 1e-9) ?? lengths[lengths.length - 1]!;
  let q = mix(swingPoses[i]!, swingPoses[i + 1]!, u);
  q = toeDown(q, 'near', NEAR_TOE, swingHeels[i]! + (swingHeels[i + 1]! - swingHeels[i]!) * u);
  q = groundFoot(q, 'far', FAR_STEP);
  const angle = swingPoses[i]!.racket! + (swingPoses[i + 1]!.racket! - swingPoses[i]!.racket!) * u;
  return racketTo(q, curve(i, u), angle);
}

/** One step of the cycle: the pose reached τ after the contact, and how. */
interface Phase {
  tau: number;
  pose: Pose;
  how?: MoveOptions;
  /** An explicit key (the swing's), not a move. */
  key?: boolean;
}
const cycle: Phase[] = [
  { tau: 0, pose: contact },
  { tau: 0.45, pose: finish, how: { keys: 4, ease: 'out' } },
  { tau: 0.9, pose: recover, how: { keys: 4, lift: 0.05 } },
  { tau: HALF - AIR / 2 - 0.1, pose: dip, how: { keys: 1 } },
  { tau: HALF - AIR / 2, pose: push, how: { keys: 1, ease: 'in' } },
  { tau: HALF, pose: top, how: { keys: 2, ease: 'out', lift: 0 } },
  { tau: HALF + AIR / 2, pose: touch, how: { keys: 2, ease: 'in', lift: 0 } },
  { tau: HALF + AIR / 2 + 0.1, pose: land, how: { keys: 1, ease: 'out' } },
  { tau: 1.95, pose: unitUp, how: { keys: 2, ease: 'in' } },
  { tau: 2.25, pose: unit, how: { keys: 3, ease: 'out' } },
  { tau: D - SWING, pose: loaded, how: { keys: 3, lift: 0.07 } },
];
// The swing: from rest (the first segment eases in), then distance ∝ time².
const FRACTIONS = [0.06, 0.16, 0.3, 0.47, 0.66, 0.84];
FRACTIONS.forEach((f, k) =>
  cycle.push({
    tau: D - SWING * (1 - Math.sqrt(f)),
    pose: swingAt(f),
    ...(k === 0 ? { how: { keys: 0, ease: 'in' as const } } : { key: true }),
  }),
);

/** The partner: the same body mirrored, a right-hander facing left. */
const mirrored = (pose: Pose): Pose =>
  swapSides({ ...pose, x: -pose.x, facing: -pose.facing as 1 | -1 });

/**
 * A figure's track: the cycle from phase `from` (its time `shift` before
 * the loop's 0), each pose through `look`, wrapped round the loop. The
 * racket angle grows a turn each time the cycle passes its contact.
 */
function track(fig: ReturnType<typeof d.player>, shift: number, look: (p: Pose) => Pose) {
  const order = [...cycle.filter((c) => c.tau >= shift), ...cycle.filter((c) => c.tau < shift)];
  order.forEach((c, k) => {
    const t = (((c.tau - shift) % D) + D) % D;
    const pose = look(c.tau < shift ? turned(c.pose) : c.pose);
    if (k === 0) fig.at(0, pose);
    else if (c.key) fig.at(t, pose);
    else fig.move(t, pose, c.how);
  });
}

const p = d.player({ racket: true });
track(p, 0, (q) => q);
p.at(D, turned(contact));

const q = d.partner({ racket: true, racketHand: 'far' });
track(q, HALF, mirrored);
q.loop({ keys: 2, ease: 'out', lift: 0 });

// ── The ball: the player's shot, then the partner's, mirrored ──
const b = d.ball('tennis');
b.at(0, CONTACT)
  .bounce(T1, B)
  .fly(HALF, [L, HIT_Y])
  .bounce(HALF + T1, -B)
  .fly(D, CONTACT);

// The whole loop is the text's step 2: the rally, one bounce each, a split
// step every time the other one hits. (Step 1's drop to start it is not shown.)
d.cue(0, 1);
// The still: the player's contact, the partner in the air in a split step.
d.poster(0);

export default d.build();
