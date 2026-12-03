/**
 * tn-wall-approach: a forehand from the mark, then in to volley.
 *
 * The player faces right, right-handed, on the mark 5 m from the wall, the
 * ball in the free (left, far) hand. They turn, drop the ball in front, step
 * in with the front foot and hit a full forehand, low to high, high on the
 * wall, finishing over the far shoulder with the back foot up on its toe;
 * the back foot then comes through into one quick step in; a split step,
 * in the air as the ball comes off the wall; a short punch volley with the
 * racket head up and a step in with the front (left) foot, the ball never
 * bouncing; a step back and the same punch again; then the
 * free hand catches the ball as it comes back, and they walk back to the
 * mark.
 *
 * The ball is solved, not drawn. The drop: let go at shoulder height with a
 * slight push forward, it bounces up to the thigh and is met just before the
 * top of the bounce (the brief's knee height would leave no room under it
 * for a low-to-high swing). The forehand: 8.5 m/s, rising, it hits the wall
 * 2.4 m up ("high on the wall") and comes back to the volley without
 * bouncing; the volleys: 11 m/s punches that hit the wall about 2.1 m up and
 * come back to the same point; the last one a little softer, back to the
 * free hand. The wall keeps 70 % of the speed; every flight is a true
 * parabola, lifted just enough to come back where the racket or the hand
 * meets it.
 *
 * Timing (check it with `sheet.ts tn-wall-approach --speeds`): the forehand
 * swing accelerates from rest all the way to the ball (keys along a smooth
 * low-to-high curve, the distance growing with the square of the time) and
 * slows over the far shoulder, never faster after the ball than at it; the
 * back foot stays on its toe through the finish and comes through as the
 * finish ends, so the step in and the split step fit before the ball is
 * back. The action is slowed 1.5× (flights fall with g / 1.5²), so the
 * swing, the split step and the punches read; the loop is 7.15 s, longer
 * than the brief's 6, for that reason.
 *
 * The volleys: from the split step's landing, the front (far, left) foot
 * steps in as the racket blocks forward, head up, the back heel rising
 * (the textbook forehand volley), then steps back to the ready stance for
 * the next one. They are hit about 3.5 m from the wall (the brief: about 4).
 *
 * The racket circles once per loop (up and back, down, forward through the
 * forehand, over the shoulder, then in front for the volleys), so its angle
 * grows by 360°; the format allows a seam of whole turns. Over the far
 * shoulder at the finish it is behind the head, so it is drawn behind from
 * where it rises clear of the head until the step in brings it out in
 * front.
 *
 * The view is 6.5 m: the real 5 m to the wall, nothing compressed. The
 * poster is the first volley.
 */
import { BALL_RADIUS, type Point } from '../../../../src/lib/drills/motion';
import {
  armTo,
  groundFoot,
  jointsOf,
  legTo,
  racketTo,
  sweetSpot,
  toeDown,
  type Side,
} from '../../ik';
import { G, drill, mix, type Pose } from '../../kit';
import { forehandFinish, tennisReady, volleyReady } from '../../poses';

const SLOW = 1.5;
const WALL = 5.0;
const R = BALL_RADIUS.tennis;
const wallX = WALL - R;
const KEEP = 0.7;

// ── Feet ──
const NEAR_MARK = 0.12; // the back (near) foot, ready and through the forehand
const FAR_MARK = -0.04;
const FAR_STEP = 0.45; // the front (far) foot steps in for the forehand
const NEAR_TOE = NEAR_MARK + 0.17;
const NEAR_IN = 0.7; // one quick step in with the back foot
const FAR_SPLIT = 0.36; // the split step lands wide
const NEAR_SPLIT = 0.74;

/** One more turn of the racket: the stroke has circled it once. */
const turned = (pose: Pose, turns = 1): Pose => ({ ...pose, racket: pose.racket! + 360 * turns });

/** Where the ball sits in the free hand: in the palm, on the forearm's front side. */
function inHand(pose: Pose, side: Side = 'far'): Point {
  const j = jointsOf(pose);
  const hand = side === 'near' ? j.nearHand : j.farHand;
  const fore = (side === 'near' ? pose.nearForearm : pose.farForearm) * (Math.PI / 180);
  return [hand[0] + 0.07 * Math.cos(fore), hand[1] + 0.07 * Math.sin(fore)];
}

// ── The forehand contact first: the drop is solved to meet it ──
let contact: Pose = { ...tennisReady(0.16), y: 0.77, torso: 10, head: 16 };
contact = toeDown(contact, 'near', NEAR_TOE, 56);
contact = groundFoot(contact, 'far', FAR_STEP);
contact = racketTo(contact, [contact.x + 0.82, 0.75], 92);
contact = armTo(contact, 'far', [contact.x + 0.3, 1.12]);
contact = turned(contact);
const C1 = sweetSpot(contact);

// ── The start and the drop ──

/** Ready on the mark: the racket in front, the ball in the free hand by its throat. */
function ready(x: number): Pose {
  let p = tennisReady(x, { near: NEAR_MARK, far: FAR_MARK });
  p = toeDown(toeDown({ ...p, y: 0.79 }, 'near', NEAR_MARK + 0.17, 82), 'far', FAR_MARK + 0.17, 82);
  p = racketTo(p, [x + 0.68, 1.24], 128);
  return armTo(p, 'far', [x + 0.42, 1.0]);
}
const start = ready(0);

// The turn: the racket goes back with its head up, the free arm comes up in
// front with the ball and lets it go at shoulder height.
let drop: Pose = { ...start, x: -0.01, y: 0.8, torso: 9, head: 10 };
drop = toeDown(drop, 'near', NEAR_MARK + 0.17, 84);
drop = toeDown(drop, 'far', FAR_MARK + 0.17, 76);
drop = racketTo(drop, [drop.x - 0.55, 1.36], 236);
// The hand under the ball, palm up, at shoulder height in front.
drop = armTo(drop, 'far', [0.5, 1.25]);
const REL = inHand(drop);

// The drop: let go with a slight push forward, one bounce, and up to C1
// just before the top of the bounce.
const fall = Math.sqrt((2 * (REL[1] - R)) / G);
const vUp = 0.75 * G * fall;
const rise = (vUp - Math.sqrt(vUp * vUp - 2 * G * (C1[1] - R))) / G;

// ── The volleys ──
// Punched from the stance the split step lands in (the right foot in
// front, as in a quick reflex volley): the weight shifts forward, the back
// heel rises, the racket head stays up and blocks forward.
// The front (far, left) foot steps in as the racket meets the ball, the
// weight moving onto it and the back heel rising.
const VOLLEY_STEP = 1.0;
let punch: Pose = { ...turned(volleyReady(0.7)), y: 0.79, torso: 16, head: 10 };
punch = toeDown(punch, 'near', NEAR_SPLIT + 0.17, 64);
punch = groundFoot(punch, 'far', VOLLEY_STEP);
punch = racketTo(punch, [0.7 + 0.76, 1.36], 146 + 360);
punch = armTo(punch, 'far', [0.7 + 0.36, 1.14]);
const C2 = sweetSpot(punch);
// The catch: the free hand out in front at chest height.
const C4: Point = [C2[0] - 0.42, 1.24];

/** From a to the wall at speed v, back to b in the air: its launch and timing. */
function shot(a: Point, b: Point, v: number) {
  const ta = (wallX - a[0]) / v;
  const tb = (wallX - b[0]) / (KEEP * v);
  const T = ta + tb;
  const vy = (b[1] - a[1] + (G * T * T) / 2) / T;
  return { ta, tb, wall: [wallX, a[1] + vy * ta - (G * ta * ta) / 2] as Point };
}
const fh = shot(C1, C2, 8.5);
const v1 = shot(C2, C2, 11);
const v2 = shot(C2, C4, 10);

// ── The timeline, real seconds × SLOW ──
const T_DROP = 0.35 * SLOW;
const T_C1 = T_DROP + (fall + rise) * SLOW;
const T_BOUNCE0 = T_DROP + fall * SLOW;
const T_W1 = T_C1 + fh.ta * SLOW;
const T_V1 = T_W1 + fh.tb * SLOW;
const T_W2 = T_V1 + v1.ta * SLOW;
const T_V2 = T_W2 + v1.tb * SLOW;
const T_W3 = T_V2 + v2.ta * SLOW;
const T_CATCH = T_W3 + v2.tb * SLOW;
const D = Math.round((T_CATCH + 1.3) * 100) / 100;

const d = drill({ duration: D, view: [-0.95, 5.55], surface: 'hard', slow: SLOW });
d.prop({ kind: 'wall', x: WALL, side: 'right', height: 3 });

// ── The player ──

// Loaded: the front foot steps in toward the ball, the racket head drops
// behind and below it, the free arm still out in front.
let loaded: Pose = { ...drop, x: 0.06, y: 0.77, torso: 10, head: 14 };
loaded = groundFoot(loaded, 'near', NEAR_MARK);
loaded = groundFoot(loaded, 'far', FAR_STEP);
loaded = racketTo(loaded, [loaded.x - 0.66, 0.62], 300);
loaded = armTo(loaded, 'far', [loaded.x + 0.44, 1.12]);

let slot: Pose = { ...loaded, x: 0.1, y: 0.77, torso: 9, head: 15 };
slot = toeDown(slot, 'near', NEAR_TOE, 80);
slot = groundFoot(slot, 'far', FAR_STEP);
slot = racketTo(slot, [slot.x - 0.36, 0.38], 336);
slot = armTo(slot, 'far', [slot.x + 0.36, 1.08]);

let pre = mix(slot, contact, 0.7);
pre = toeDown(pre, 'near', NEAR_TOE, 64);
pre = groundFoot(pre, 'far', FAR_STEP);
pre = racketTo(pre, [C1[0] - 0.4, C1[1] - 0.3], 420);

// ── The forward swing, from rest to the ball ──
// The racket head runs along a smooth curve through the loaded, slot, pre
// and contact heads and ACCELERATES the whole way (its distance along the
// curve grows with the square of the time), so it is fastest at the ball.
const SWING = 0.4;
const swingPoses = [loaded, slot, pre, contact];
const swingHeels = [90, 80, 64, 56];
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
/** The swing's pose a fraction `f` of the way along the head's curve. */
function swingAt(f: number): Pose {
  const want = f * total;
  const [i, u] = lengths.find((l) => l[2] >= want - 1e-9) ?? lengths[lengths.length - 1]!;
  let q = mix(swingPoses[i]!, swingPoses[i + 1]!, u);
  q = toeDown(q, 'near', NEAR_TOE, swingHeels[i]! + (swingHeels[i + 1]! - swingHeels[i]!) * u);
  q = groundFoot(q, 'far', FAR_STEP);
  const angle = swingPoses[i]!.racket! + (swingPoses[i + 1]!.racket! - swingPoses[i]!.racket!) * u;
  return racketTo(q, curve(i, u), angle);
}

// The finish, high over the far shoulder, kept a little more compact than a
// baseline forehand's so the racket is never faster after the ball than at
// it; the back foot already coming through into the step in.
let finish = turned(forehandFinish(0.3, { near: NEAR_TOE, far: FAR_STEP }));
// The back foot stays on its toe through the finish; it comes through after.
finish = toeDown(finish, 'near', NEAR_TOE, 40);
finish = racketTo(finish, [finish.x - 0.1, 1.88], 214 + 360);
finish = armTo(finish, 'far', [finish.x + 0.2, 1.22]);
// Over the far shoulder the racket is behind the head: drawn behind, from
// where it rises clear of the head until the step in brings it out in front.
finish = { ...finish, racketFront: false };

// ── The split step: one quick step in, the hop, a wide landing ──
// The racket comes down in front through the step and the hop.
let stepIn: Pose = { ...turned(volleyReady(0.46)), y: 0.83, torso: 10 };
stepIn = groundFoot(stepIn, 'near', NEAR_IN);
stepIn = toeDown(stepIn, 'far', FAR_STEP + 0.17, 60);
stepIn = racketTo(stepIn, [stepIn.x + 0.2, 1.84], 186 + 360);
stepIn = armTo(stepIn, 'far', [stepIn.x + 0.36, 1.2]);

const HOP = 0.07;
const g = G / (SLOW * SLOW);
const AIR = Math.sqrt((8 * HOP) / g);
/** The top of the hop, just as the ball comes off the wall. */
const T_HOP = T_W1 + 0.15;
/** In the air: both ankles on their points, the feet at an absolute angle, toes a little down. */
const air = (x: number, y: number, near: Point, far: Point): Pose => {
  let p: Pose = { ...turned(volleyReady(x)), y, torso: 12 };
  p = legTo(p, 'near', near);
  p = legTo(p, 'far', far);
  const foot = (shin: number) => Math.min(shin + 125, Math.max(shin + 30, 76));
  p = { ...p, nearFoot: foot(p.nearShin), farFoot: foot(p.farShin) };
  return racketTo(p, [x + 0.5, y + 0.64], 150 + 360);
};
let push: Pose = { ...turned(volleyReady(0.5)), y: 0.86, torso: 11 };
push = toeDown(push, 'near', NEAR_IN + 0.17, 56);
push = toeDown(push, 'far', FAR_STEP + 0.17, 56);
push = racketTo(push, [push.x + 0.38, 1.7], 168 + 360);
const top = air(
  0.51,
  0.86 + HOP,
  [(NEAR_IN + NEAR_SPLIT) / 2, 0.04 + HOP + 0.07],
  [(FAR_STEP + FAR_SPLIT) / 2, 0.04 + HOP + 0.07],
);
let touch: Pose = { ...turned(volleyReady(0.52)), y: 0.86, torso: 12 };
touch = toeDown(touch, 'near', NEAR_SPLIT + 0.17, 66);
touch = toeDown(touch, 'far', FAR_SPLIT + 0.17, 66);
touch = racketTo(touch, [touch.x + 0.5, 1.5], 148 + 360);
let land: Pose = { ...turned(volleyReady(0.52)), y: 0.76, torso: 15 };
land = toeDown(land, 'near', NEAR_SPLIT + 0.17, 80);
land = toeDown(land, 'far', FAR_SPLIT + 0.17, 70);
land = racketTo(land, [land.x + 0.5, 1.42], 148 + 360);

// Ready between the punches: the racket up in front, on the balls of the feet.
const ready2 = (x: number): Pose => {
  let p: Pose = { ...turned(volleyReady(x)), y: 0.78, torso: 14 };
  p = toeDown(p, 'near', NEAR_SPLIT + 0.17, 80);
  p = toeDown(p, 'far', FAR_SPLIT + 0.17, 76);
  return racketTo(p, [x + 0.52, 1.44], 148 + 360);
};
const between = ready2(0.52);
// Set: the racket a little back, head up, the weight starting forward; then
// the short block into the ball.
let plant: Pose = { ...mix(between, punch, 0.45) };
plant = toeDown(plant, 'near', NEAR_SPLIT + 0.17, 76);
// The step in: the front foot on its way, low over the court.
plant = legTo(plant, 'far', [(FAR_SPLIT + VOLLEY_STEP) / 2 + 0.04, 0.11]);
plant = { ...plant, farFoot: plant.farShin + 96 };
plant = racketTo(plant, [C2[0] - 0.22, C2[1] + 0.08], 152 + 360);
// The punch's short follow: the racket block goes on a hand's width and stops.
const punchFollow = racketTo(punch, [C2[0] + 0.12, C2[1] + 0.04], 146 + 360);

// The catch: the free hand reaches out in front for the ball, the racket
// down at the side out of its way.
let catchPose: Pose = { ...ready2(0.5), torso: 12, head: 10 };
catchPose = racketTo(catchPose, [catchPose.x + 0.6, 0.92], 92 + 360);
catchPose = armTo(catchPose, 'far', [C4[0] - 0.01, C4[1] - 0.07]);
const catchGive = armTo(catchPose, 'far', [C4[0] - 0.13, C4[1] - 0.04]);

// Walking back to the mark: the front foot steps back past the other to its
// mark, then the other, and the racket comes up to ready.
let back1: Pose = { ...turned(tennisReady(0.26)), y: 0.85, torso: 7, head: 5 };
back1 = groundFoot(back1, 'near', NEAR_MARK);
back1 = toeDown(back1, 'far', FAR_SPLIT + 0.17, 86);
back1 = racketTo(back1, [0.26 + 0.62, 1.12], 112 + 360);
back1 = armTo(back1, 'far', [0.26 + 0.3, 1.08]);
let back2: Pose = { ...back1, x: 0.02, y: 0.83, torso: 10 };
back2 = groundFoot(back2, 'near', NEAR_MARK);
back2 = groundFoot(back2, 'far', FAR_MARK);
back2 = racketTo(back2, [0.02 + 0.66, 1.22], 124 + 360);
back2 = armTo(back2, 'far', [0.02 + 0.4, 1.0]);

const p = d.player({ racket: true });
p.at(0, start)
  .hold(0.12)
  .move(T_DROP, drop, { keys: 2 })
  .move(T_C1 - SWING, loaded, { keys: 4, lift: 0.06 });
// From rest (the first segment eases in), then distance ∝ time².
const FRACTIONS = [0.06, 0.16, 0.3, 0.47, 0.66, 0.84];
p.move(T_C1 - SWING * (1 - Math.sqrt(FRACTIONS[0]!)), swingAt(FRACTIONS[0]!), {
  keys: 0,
  ease: 'in',
});
for (const f of FRACTIONS.slice(1)) p.at(T_C1 - SWING * (1 - Math.sqrt(f)), swingAt(f));
p.at(T_C1, contact)
  .move(T_C1 + 0.4, finish, { keys: 7, ease: 'out', lift: 0.08, layerAt: 0.5 })
  .move(T_HOP - AIR / 2 - 0.12, stepIn, { keys: 3, lift: 0.04 })
  .move(T_HOP - AIR / 2, push, { keys: 1, ease: 'in' })
  .move(T_HOP, top, { keys: 2, ease: 'out', lift: 0 })
  .move(T_HOP + AIR / 2, touch, { keys: 2, ease: 'in', lift: 0 })
  .move(T_HOP + AIR / 2 + 0.1, land, { keys: 1, ease: 'out' })
  .move(T_V1 - 0.38, between, { keys: 2 })
  .move(T_V1 - 0.13, plant, { keys: 2, lift: 0.05, ease: 'in' })
  .move(T_V1, punch, { keys: 2, ease: 'linear' })
  .move(T_V1 + 0.1, punchFollow, { keys: 0, ease: 'out' })
  .move(T_V1 + 0.46, between, { keys: 4, lift: 0.05 })
  .hold(T_V2 - 0.38)
  .move(T_V2 - 0.13, plant, { keys: 2, lift: 0.05, ease: 'in' })
  .move(T_V2, punch, { keys: 2, ease: 'linear' })
  .move(T_V2 + 0.1, punchFollow, { keys: 0, ease: 'out' })
  .move(T_V2 + 0.46, between, { keys: 4, lift: 0.05 })
  .move(T_CATCH, catchPose, { keys: 4 })
  .move(T_CATCH + 0.15, catchGive, { keys: 0, ease: 'out' })
  .move(T_CATCH + 0.65, back1, { keys: 5, lift: 0.05 })
  .move(D - 0.3, back2, { keys: 3, lift: 0.05 })
  .loop({ keys: 1 });

// ── The ball ──
const b = d.ball('tennis');
function ride(from: number, to: number, step = 0.04) {
  const n = Math.max(1, Math.round((to - from) / step));
  for (let i = 0; i <= n; i++) {
    const t = from + ((to - from) * i) / n;
    if (i === 0 && b.keys.length > 0) continue;
    b.at(t, inHand(p.poseAt(t)));
  }
}
ride(0, T_DROP);
// The drop: straight down with a little forward drift, then up to C1.
const vx0 = (C1[0] - REL[0]) / (fall + 0.8 * rise);
b.bounce(T_BOUNCE0, REL[0] + vx0 * fall)
  .fly(T_C1, C1)
  .fly(T_W1, fh.wall)
  .fly(T_V1, C2)
  .fly(T_W2, v1.wall)
  .fly(T_V2, C2)
  .fly(T_W3, v2.wall)
  .fly(T_CATCH, C4);
ride(T_CATCH, D);

// Step 1 the forehand from the mark, step 2 in, split, volley, step 3 the
// volleys go on, then the catch and the walk back.
d.cue(0, 0)
  .cue(T_C1 + 0.4, 1)
  .cue(T_V1 + 0.2, 2);
// The still: the first volley, the ball on the strings, racket head up.
d.poster(T_V1);

export default d.build();
