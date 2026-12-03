/**
 * tn-up-and-back: up to the front cone for a shadow volley, back past the
 * centre to the rear cone for a shadow forehand, and back to the centre.
 *
 * The player faces right the whole loop, racket in hand, three cones on the
 * ground: the centre, a front cone 3 m to the right and a rear cone 3 m to
 * the left (the text's distances, drawn as they are). From the ready
 * position at the centre: a split step; a run to the front cone, big steps
 * then small ones; a shadow forehand volley, a short punch with the racket
 * head up, the front foot stepping in; straight back to the centre with
 * small quick steps backwards, still facing forward; a split step at the
 * centre; quick steps back to the rear cone, the shoulders turning and the
 * racket going back early, while still moving; a shadow forehand from low
 * to high, finishing over the far shoulder; a run forward to the centre and
 * the ready position until the loop starts again.
 *
 * No ball: both strokes are shadow strokes (the text). Every step is one
 * foot and four keys: it lifts straight off its spot, passes under the hips
 * with the knee bent, and is set down from just above its landing spot, so
 * it never scrapes or slides; the
 * swinging foot passes the planted one and lands a set distance in front of
 * (running) or behind (backpedalling) the hips' new place, so the feet
 * always alternate. The hips run at a steady speed within each step; the
 * steps lengthen and shorten to accelerate and brake.
 *
 * The racket circles once a loop through the forehand (back, down,
 * forward, over the shoulder, back over the top), so its angle grows by
 * 360° over the loop.
 *
 * Real time: the brief's timings are a real tennis player's (3 m in about
 * 0.9 s from a split step), and its 7 s loop holds them; the volley comes at
 * 1.46 s and the forehand at 4.8 s (the brief: 1.1 and 4.2), the steps
 * needing that time. The view is 7.4 m.
 * The poster is the shadow forehand at the rear cone.
 */
import type { Point } from '../../../../src/lib/drills/motion';
import { armTo, jointsOf, legTo, racketTo, toeDown, type Side } from '../../ik';
import { drill, mix, type Pose } from '../../kit';
import { forehandFinish, tennisReady } from '../../poses';

const D = 7;
const CONE = 3;

const d = drill({ duration: D, view: [-3.7, 3.7], surface: 'hard' });
d.prop({ kind: 'cone', x: -CONE });
d.prop({ kind: 'cone', x: 0 });
d.prop({ kind: 'cone', x: CONE });

// ── Poses ──

/** A foot: its toe on the ground at x (the foot at `foot`°: 90 flat, lower heel up), or its ankle in the air. */
type Foot = { toe: number; foot: number } | { air: Point; foot: number };

interface Body {
  x: number;
  y: number;
  near: Foot;
  far: Foot;
  torso?: number;
  head?: number;
}

const SHIN = { near: 'nearShin', far: 'farShin' } as const;
const FOOT = { near: 'nearFoot', far: 'farFoot' } as const;

function place(p: Pose, side: Side, f: Foot): Pose {
  if ('toe' in f) return toeDown(p, side, f.toe, f.foot);
  const q = legTo(p, side, f.air);
  const shin = q[SHIN[side]];
  return { ...q, [FOOT[side]]: Math.min(shin + 125, Math.max(shin + 30, f.foot)) };
}

/** The body on its feet, the racket carried in front in both hands. */
function carry(b: Body, racket = 128, lift = 0): Pose {
  let p: Pose = { ...tennisReady(b.x), y: b.y, torso: b.torso ?? 14, head: b.head ?? 5 };
  p = place(place(p, 'near', b.near), 'far', b.far);
  p = racketTo(p, [b.x + 0.64, b.y + 0.42 + lift], racket);
  return armTo(p, 'far', jointsOf(p).racket!.throat);
}

/** One more turn of the racket: the forehand has circled it once. */
const turned = (pose: Pose, turns = 1): Pose => ({ ...pose, racket: pose.racket! + 360 * turns });

const p = d.player({ racket: true });

// ── Steps ──

/** Where the feet are: their toes, front or back, and which foot is which. */
interface Feet {
  x: number;
  near: number;
  far: number;
  /** The hips' height where the step starts, when it is not the gait's own (after a landing). */
  y?: number;
}

/**
 * One step: the `side` foot from its toe to `land`, the hips from `feet.x`
 * to `to`, over [t0, t1]. Four keys: lifted off the spot, passing under the
 * hips, set over the landing spot, landed. `look` dresses each body (the
 * racket, the arms).
 */
function step(
  feet: Feet,
  side: Side,
  land: number,
  to: number,
  t0: number,
  t1: number,
  forward: boolean,
  look: (b: Body, u: number) => Pose,
): Feet {
  const from = feet[side];
  const other: Side = side === 'near' ? 'far' : 'near';
  const planted = feet[other];
  // The planted foot rolls onto its toe as the hips pass over it.
  const plantedFoot = (u: number) => (forward ? 84 - 26 * u : 78 - 8 * u);
  const hips = (u: number) => feet.x + (to - feet.x) * u;
  const base = forward ? 0.82 : 0.795;
  const start = feet.y ?? base;
  const bob = (u: number) =>
    start + (base - start) * u + (forward ? 0.02 : 0.01) * Math.sin(Math.PI * u);
  const body = (u: number, moving: Foot): Body =>
    ({
      x: hips(u),
      y: bob(u),
      [side]: moving,
      [other]: { toe: planted, foot: plantedFoot(u) },
      torso: forward ? 18 : 12,
    }) as unknown as Body;
  // Running, the back foot leaves its toe and kicks up behind the hips;
  // backpedalling, the front foot lifts just off its spot.
  const liftedAnkle = (): Point => {
    // Straight up off the toe's spot, and forward only as far as the leg
    // needs to reach it from where the hips have got to.
    const hx = hips(0.22);
    const hy = bob(0.22);
    let x = from - 0.1;
    while (Math.hypot(hx - x, hy - 0.25) > 0.84) x += 0.01;
    return [x, 0.25];
  };
  const lifted: Foot = forward
    ? { air: liftedAnkle(), foot: 44 }
    : { air: [from - 0.24, 0.17], foot: 76 };
  // Passing under the hips the knee is bent, so the foot clears the ground.
  const mid = forward ? 0.52 : 0.47;
  const passing: Foot = forward
    ? { air: [hips(mid) + 0.02, 0.28], foot: 66 }
    : { air: [hips(mid) - 0.04, 0.17], foot: 74 };
  // Before it lands the foot is set over its spot: running, heel a little
  // first; backpedalling, the toe right above the spot, 5 cm up.
  const over: Foot = forward
    ? { air: [land - 0.2, 0.1], foot: 88 }
    : { air: [land - 0.16, 0.148], foot: 70 };
  const landed: Foot = { toe: land, foot: forward ? 84 : 76 };
  const T = t1 - t0;
  p.at(t0 + 0.22 * T, look(body(0.22, lifted), 0.22));
  p.at(t0 + mid * T, look(body(mid, passing), mid));
  p.at(t0 + 0.8 * T, look(body(0.8, over), 0.8));
  p.at(t1, look(body(1, landed), 1));
  return { x: to, [side]: land, [other]: planted } as unknown as Feet;
}

// ── The loop ──

// Ready at the centre, on the balls of the feet.
const readyBody: Body = {
  x: 0,
  y: 0.79,
  near: { toe: 0.27, foot: 82 },
  far: { toe: 0.09, foot: 82 },
};
const ready = carry(readyBody);
p.at(0, ready).hold(0.12);

/** A split step from where the feet are to a wide, low landing around `at`. */
function splitStep(feet: Feet, at: number, t: number): Feet {
  const landNear = at + 0.33;
  const landFar = at + 0.03;
  p.move(
    t + 0.08,
    carry({
      x: feet.x,
      y: 0.76,
      near: { toe: feet.near, foot: 80 },
      far: { toe: feet.far, foot: 72 },
    }),
    { keys: 0 },
  );
  p.move(
    t + 0.16,
    carry({
      x: feet.x + 0.01,
      y: 0.86,
      near: { toe: feet.near, foot: 56 },
      far: { toe: feet.far, foot: 56 },
    }),
    { keys: 0, ease: 'in' },
  );
  p.move(
    t + 0.28,
    carry(
      {
        x: (feet.x + at) / 2,
        y: 0.93,
        near: { air: [(feet.near + landNear) / 2 - 0.16, 0.17], foot: 74 },
        far: { air: [(feet.far + landFar) / 2 - 0.16, 0.17], foot: 74 },
      },
      128,
      0.04,
    ),
    { keys: 0, ease: 'out' },
  );
  p.move(
    t + 0.4,
    carry({ x: at, y: 0.86, near: { toe: landNear, foot: 64 }, far: { toe: landFar, foot: 64 } }),
    { keys: 0, ease: 'in' },
  );
  p.move(
    t + 0.47,
    carry({
      x: at,
      y: 0.74,
      near: { toe: landNear, foot: 78 },
      far: { toe: landFar, foot: 76 },
      torso: 18,
    }),
    { keys: 0, ease: 'out' },
  );
  return { x: at, near: landNear, far: landFar, y: 0.74 };
}

const plain = (b: Body): Pose => carry(b);

// Split at the centre, then run to the front cone: big steps, then small ones.
let feet = splitStep({ x: 0, near: 0.27, far: 0.09 }, 0.04, 0.12);
feet = step(feet, 'far', 0.72, 0.42, 0.59, 0.8, true, plain);
feet = step(feet, 'near', 1.36, 1.0, 0.8, 0.99, true, plain);
feet = step(feet, 'far', 1.94, 1.58, 0.99, 1.16, true, plain);
feet = step(feet, 'near', 2.3, 2.0, 1.16, 1.31, true, (b, u) => carry(b, 128 + 22 * u, 0.06 * u));

// The volley: the front (far) foot steps in with a short punch, racket head
// up, the free hand out in front, then the weight comes back. The front toe
// stops just short of the cone, so the cone stays in sight; the punch meets
// the (shadow) ball over it.
const VOLLEY_X = 2.2;
const VOLLEY_TOE = 2.72;
feet = step(feet, 'far', VOLLEY_TOE, VOLLEY_X, 1.31, 1.46, true, (b, u) => {
  let q = carry(b, 150, 0.06);
  if (u < 1) return racketTo(q, [b.x + 0.5, 1.5], 152);
  q = racketTo(q, [VOLLEY_X + 0.78, 1.42], 146);
  return armTo(q, 'far', [VOLLEY_X + 0.36, 1.12]);
});
const punch = p.poseAt(1.46);
p.move(1.56, racketTo(punch, [VOLLEY_X + 0.86, 1.44], 146), { keys: 0, ease: 'out' });
const settleBody: Body = {
  x: VOLLEY_X - 0.04,
  y: 0.8,
  near: { toe: feet.near, foot: 78 },
  far: { toe: feet.far, foot: 78 },
  torso: 12,
};
p.move(1.76, carry(settleBody), { keys: 1 });
feet = { ...feet, x: settleBody.x };

// Straight back to the centre: small quick steps backwards, facing forward.
const BACK = 0.2;
[1.78, 1.38, 0.98, 0.58, 0.18].forEach((x, k) => {
  const side: Side = k % 2 === 0 ? 'far' : 'near';
  feet = step(feet, side, x - 0.08, x, 1.76 + k * BACK, 1.76 + (k + 1) * BACK, false, plain);
});

// Split at the centre again.
feet = splitStep(feet, 0.02, 2.76);

// Back to the rear cone: quick steps backwards, the shoulders turning and
// the racket going back early, while still moving.
const turnLook =
  (k: number) =>
  (b: Body, u: number): Pose => {
    // The racket comes up in front over the first step, sweeps back past the
    // head over the second step (the crossing as brief as in tn-wall-forehand's
    // unit turn, the racket slower than there) and settles over the third.
    const tau = k + u;
    const turn =
      tau < 1 ? 0.3 * tau : tau < 2 ? 0.3 + 0.5 * (tau - 1) : 0.8 + 0.2 * Math.min(1, tau - 2);
    const front = carry(b, 128);
    const up = armTo(racketTo(front, [b.x + 0.42, 1.5], 186), 'far', [b.x + 0.36, 1.2]);
    // Over the last two steps the racket head starts to sink behind, ready to
    // drop below the ball.
    const sink = Math.max(0, Math.min(1, (tau - 3) / 2));
    const back = armTo(
      racketTo(front, [b.x - 0.56 - 0.04 * sink, 1.26 - 0.34 * sink], 240 + 45 * sink),
      'far',
      [b.x + 0.42, 1.2],
    );
    if (turn <= 0.3) return mix(front, up, turn / 0.3);
    return mix(up, back, (turn - 0.3) / 0.7);
  };
const REAR: number[] = [-0.46, -0.96, -1.46, -1.96, -2.48];
REAR.forEach((x, k) => {
  const side: Side = k % 2 === 0 ? 'near' : 'far';
  const last = k === REAR.length - 1;
  feet = step(
    feet,
    side,
    last ? -2.64 : x - 0.08,
    x,
    3.25 + k * 0.2,
    3.25 + (k + 1) * 0.2,
    false,
    turnLook(k),
  );
});

// The shadow forehand at the rear cone: the racket drops low behind, the
// weight comes forward onto the front foot, low to high, over the far shoulder.
const NEAR_TOE = feet.near;
const FAR_TOE = feet.far;
let loaded = carry({
  x: feet.x + 0.02,
  y: 0.78,
  near: { toe: NEAR_TOE, foot: 74 },
  far: { toe: FAR_TOE, foot: 86 },
});
loaded = armTo(racketTo(loaded, [loaded.x - 0.64, 0.66], 300), 'far', [loaded.x + 0.44, 1.16]);
let slot = carry({
  x: feet.x + 0.1,
  y: 0.78,
  near: { toe: NEAR_TOE, foot: 70 },
  far: { toe: FAR_TOE, foot: 88 },
});
slot = armTo(racketTo(slot, [slot.x - 0.34, 0.46], 336), 'far', [slot.x + 0.34, 1.12]);
let contact = carry({
  x: feet.x + 0.18,
  y: 0.8,
  near: { toe: NEAR_TOE, foot: 52 },
  far: { toe: FAR_TOE, foot: 88 },
  torso: 6,
  head: 10,
});
contact = armTo(racketTo(contact, [contact.x + 0.84, 0.98], 94 + 360), 'far', [
  contact.x + 0.24,
  1.18,
]);
let pre = mix(slot, contact, 0.7);
pre = toeDown(toeDown(pre, 'near', NEAR_TOE, 64), 'far', FAR_TOE, 88);
pre = racketTo(pre, [contact.x + 0.42, 0.68], 420);
let finish = turned(forehandFinish(feet.x + 0.26, { near: NEAR_TOE, far: FAR_TOE }));
finish = toeDown(toeDown(finish, 'near', NEAR_TOE, 40), 'far', FAR_TOE, 88);
// The forward swing accelerates from rest all the way to the (shadow) ball:
// keys along a smooth curve through the loaded, slot, pre and contact
// heads, the distance along it growing with the square of the time.
const T_HIT = 4.8;
const SWING = 0.4;
p.move(T_HIT - SWING, loaded, { keys: 1, ease: 'out' });
const swingPoses = [loaded, slot, pre, contact];
const swingHeels = [74, 70, 64, 52];
const knots = swingPoses.map((q) => jointsOf(q).racket!.head);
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
  const [i, u] = lengths.find((l) => l[2] >= f * total - 1e-9) ?? lengths[lengths.length - 1]!;
  let q = mix(swingPoses[i]!, swingPoses[i + 1]!, u);
  q = toeDown(q, 'near', NEAR_TOE, swingHeels[i]! + (swingHeels[i + 1]! - swingHeels[i]!) * u);
  q = toeDown(q, 'far', FAR_TOE, 88);
  const angle = swingPoses[i]!.racket! + (swingPoses[i + 1]!.racket! - swingPoses[i]!.racket!) * u;
  return racketTo(q, curve(i, u), angle);
}
const FRACTIONS = [0.06, 0.16, 0.3, 0.47, 0.66, 0.84];
p.move(T_HIT - SWING * (1 - Math.sqrt(FRACTIONS[0]!)), swingAt(FRACTIONS[0]!), {
  keys: 0,
  ease: 'in',
});
for (const f of FRACTIONS.slice(1)) p.at(T_HIT - SWING * (1 - Math.sqrt(f)), swingAt(f));
p.at(T_HIT, contact).move(5.17, finish, { keys: 3, ease: 'out' });
feet = { x: finish.x, near: NEAR_TOE, far: FAR_TOE };

// Run forward to the centre, the back foot first, the racket coming back to
// the front over the top.
const runLook =
  (k: number) =>
  (b: Body, u: number): Pose => {
    // The arms come from the finish to the carry over the first three steps.
    const v = Math.min(1, (k + u) / 3);
    const s = v * v * (3 - 2 * v);
    const c = carry(b, 128 + 360);
    const lerp = (a: number, z: number) => a + (z - a) * s;
    return {
      ...c,
      nearUpperArm: lerp(finish.nearUpperArm, c.nearUpperArm),
      nearForearm: lerp(finish.nearForearm, c.nearForearm),
      farUpperArm: lerp(finish.farUpperArm, c.farUpperArm),
      farForearm: lerp(finish.farForearm, c.farForearm),
      racket: lerp(finish.racket!, c.racket!),
    };
  };
feet = step(feet, 'near', -1.52, -1.86, 5.17, 5.39, true, runLook(0));
feet = step(feet, 'far', -0.9, -1.24, 5.39, 5.57, true, runLook(1));
feet = step(feet, 'near', -0.3, -0.62, 5.57, 5.75, true, runLook(2));
feet = step(feet, 'far', 0.09, -0.16, 5.75, 5.93, true, runLook(3));
// A last small step into the ready position at the centre.
feet = step(feet, 'near', 0.27, 0.0, 5.93, 6.15, true, runLook(4));
// Ready at the centre, bouncing lightly on the balls of the feet until the
// loop starts again.
p.move(6.45, turned(ready), { keys: 1 })
  .move(6.72, turned(carry({ ...readyBody, y: 0.775, torso: 15 })), { keys: 0 })
  .move(D, turned(ready), { keys: 0 });

// Step 1 ready at the centre, step 2 the split, the run to the volley and
// back, step 3 the split, back to the forehand and the return.
d.cue(0, 0).cue(0.12, 1).cue(2.76, 2).cue(6.15, 0);
// The still: the shadow forehand at the rear cone.
d.poster(4.8);

export default d.build();
