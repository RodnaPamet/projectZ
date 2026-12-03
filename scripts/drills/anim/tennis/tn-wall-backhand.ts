/**
 * tn-wall-backhand: a two-handed backhand against a wall, one bounce (the
 * text's step 4, the backhand-only rally).
 *
 * The player faces right, right-handed, both hands on the grip all loop
 * (the right one at the bottom, the left one touching above it). The ball
 * comes back off the wall and bounces once; the player split-steps as it
 * hits the wall, turns and takes the racket back by the far (left) hip with
 * both hands, the racket going behind the body, lets the head drop low,
 * steps in with the front (near, right) foot, swings low to high with both
 * arms together and the weight moving forward, meets the ball in front of
 * the front foot at waist height, finishes high over the near shoulder with
 * both hands still on the grip, and recovers to the mark.
 *
 * The racket circles once per stroke (up and back, down behind, forward,
 * over the near shoulder, back over the top), so its angle grows by 360°
 * over the loop. It is drawn behind the torso (60 %) from early in the
 * turn, while it is still out in front and clear of the head, to the
 * contact, where it is out in front again: the backhand's take-back really
 * is on the far side.
 *
 * The ball is solved, not drawn: a half-pace 7 m/s shot rising off the
 * strings (the text: "hit at half pace"), a wall that keeps 70 % of the
 * speed, a court bounce that keeps 78 % of the vertical and 80 % of the
 * horizontal speed, and the shot's lift chosen so the ball comes back
 * through the very same contact point. That real rally is slowed to the 4 s
 * loop, flights falling with g / SLOW².
 *
 * Timing (check it with `sheet.ts tn-wall-backhand --speeds`): an unhurried
 * turn done before the bounce, a short settle while the ball comes up, then
 * a forward swing that accelerates from rest all the way to the ball (keys
 * along a smooth low-to-high curve, the distance growing with the square of
 * the time), a follow-through that slows to the finish, and a recovery
 * slower than the stroke. The swing is kept to about 5 m/s (loop time) and
 * brushes up steeply at the contact, so the half-pace ball leaves the
 * strings ahead of the racket instead of being overtaken by it.
 *
 * The brief's two backhands per loop would only repeat the same stroke, as
 * in tn-wall-forehand; one is shown, slowed, so the take-back and the two
 * hands read. The view is 7.3 m: the real 5.8 m to the wall, nothing
 * compressed. The poster is the contact.
 */
import { BALL_RADIUS, type Point } from '../../../../src/lib/drills/motion';
import { armTo, groundFoot, jointsOf, racketTo, sweetSpot, toeDown } from '../../ik';
import { G, drill, mix, type Pose } from '../../kit';
import { backhandContact, backhandFinish, splitUp, tennisReady } from '../../poses';

const D = 4;
const WALL = 5.9;
const R = BALL_RADIUS.tennis;

/** The back (far) foot stays here all stroke; the front (near) foot steps in and back. */
const FAR = 0.0;
const FAR_TOE = FAR + 0.17;
const NEAR_READY = 0.16;
const NEAR_STEP = 0.52;

/** The left hand sits on the handle right above the right one. */
const HANDS_APART = 0.09;

/**
 * The racket in both hands: the head centre on `head` at `angle`, the far
 * hand just above the near one on the handle (pulled in to the arm's reach
 * where the handle is a few millimetres beyond it).
 */
function bothHands(pose: Pose, head: Point, angle: number): Pose {
  const p = racketTo(pose, head, angle);
  const j = jointsOf(p);
  const dir: Point = [
    p.facing * Math.sin((angle * Math.PI) / 180),
    -Math.cos((angle * Math.PI) / 180),
  ];
  const want: Point = [j.nearHand[0] + HANDS_APART * dir[0], j.nearHand[1] + HANDS_APART * dir[1]];
  const reach = 0.574;
  const off: Point = [want[0] - j.shoulder[0], want[1] - j.shoulder[1]];
  const far = Math.hypot(off[0], off[1]);
  const hand: Point =
    far <= reach
      ? want
      : [j.shoulder[0] + (off[0] * reach) / far, j.shoulder[1] + (off[1] * reach) / far];
  return armTo(p, 'far', hand);
}

// ── Contact first: the ball is solved through the racket's sweet spot ──
let contactPose = backhandContact(0.3, { near: NEAR_STEP, far: FAR_TOE });
contactPose = toeDown(contactPose, 'far', FAR_TOE, 58);
const C = sweetSpot(contactPose);

/** One real rally from C: to the wall, down to the court, back up through C. */
function rally(vx: number, vy: number) {
  const wallX = WALL - R;
  const t1 = (wallX - C[0]) / vx;
  const wallY = C[1] + vy * t1 - (G * t1 * t1) / 2;
  const vyWall = vy - G * t1;
  // From the wall down to the court: wallY + vyWall·t − g·t²/2 = R.
  const t2 = (vyWall + Math.sqrt(vyWall * vyWall + 2 * G * (wallY - R))) / G;
  const bounceX = wallX - 0.7 * vx * t2;
  const vyUp = -0.78 * (vyWall - G * t2);
  const t3 = (bounceX - C[0]) / (0.8 * 0.7 * vx);
  const arriveY = R + vyUp * t3 - (G * t3 * t3) / 2;
  return { t1, t2, t3, vyWall, wall: [wallX, wallY] as Point, bounceX, arriveY };
}

// The lift that brings the ball back through C (more lift, higher arrival).
const VX = 7;
let lo = 0;
let hi = 8;
for (let i = 0; i < 80; i++) {
  const mid = (lo + hi) / 2;
  if (rally(VX, mid).arriveY < C[1]) lo = mid;
  else hi = mid;
}
const shot = rally(VX, (lo + hi) / 2);
const SLOW = D / (shot.t1 + shot.t2 + shot.t3);

// Loop time 0 is the split step's landing, 0.1 s (real) after the ball hits the wall.
const T_WALL = D - 0.1 * SLOW;
const T_CONTACT = T_WALL - shot.t1 * SLOW;
const T_BOUNCE = T_WALL + shot.t2 * SLOW - D;

const d = drill({ duration: D, view: [-0.95, 6.35], surface: 'hard', slow: SLOW });
d.prop({ kind: 'wall', x: WALL, side: 'right', height: 3 });

// ── The player ──

/** One more turn of the racket: the stroke has circled it once. */
const turned = (pose: Pose): Pose => ({ ...pose, racket: pose.racket! + 360 });

/** Ready, both hands on the grip in front, on the balls of the feet. */
function ready(x: number, y: number, heels: number): Pose {
  let p: Pose = { ...tennisReady(x, { near: NEAR_READY, far: FAR }), y };
  p = toeDown(toeDown(p, 'near', NEAR_READY + 0.17, heels), 'far', FAR_TOE, heels);
  return bothHands(p, [x + 0.7, 1.22], 128);
}

const land = ready(0.07, 0.765, 80);

// The turn, in two halves so the racket never sweeps across the face. First
// both hands draw it back to the far hip with its head still up and in
// front of them, so the head passes behind the chest; from here to the
// contact the racket is behind the body.
let turn: Pose = { ...land, x: 0.05, y: 0.785, torso: 13, head: 6, racketFront: false };
turn = groundFoot(turn, 'far', FAR);
turn = toeDown(turn, 'near', NEAR_READY + 0.17, 77);
turn = bothHands(turn, [turn.x + 0.06, 1.34], 160);

// Then the head swings up and back behind the shoulders, pointing back and
// up, as the shoulders finish turning and the weight settles back.
let unit: Pose = { ...turn, x: 0.04, y: 0.79, torso: 12, head: 6 };
unit = groundFoot(unit, 'far', FAR);
unit = toeDown(unit, 'near', NEAR_READY + 0.17, 74);
unit = bothHands(unit, [unit.x - 0.5, 1.3], 215);

// Loaded: the front foot has stepped in, the weight still back over the
// back foot, the racket head dropped behind and below the coming ball, both
// arms long. A short wait here, as the ball comes up off the bounce.
let loaded: Pose = { ...unit, x: 0.1, y: 0.785, torso: 14, head: 9 };
loaded = groundFoot(loaded, 'far', FAR);
loaded = groundFoot(loaded, 'near', NEAR_STEP);
loaded = bothHands(loaded, [loaded.x - 0.56, 0.63], 300);

// Settling while the ball comes up off the bounce: the head sinks a little
// more and the knees load, so the swing starts from rest.
let sunk: Pose = { ...loaded, x: 0.11, y: 0.78, torso: 14, head: 10 };
sunk = toeDown(sunk, 'far', FAR_TOE, 86);
sunk = groundFoot(sunk, 'near', NEAR_STEP);
sunk = bothHands(sunk, [sunk.x - 0.5, 0.58], 306);

// The slot: hips start forward, the racket head at its lowest, the back heel rising.
let slot: Pose = { ...loaded, x: 0.15, y: 0.78, torso: 11, head: 10 };
slot = toeDown(slot, 'far', FAR_TOE, 80);
slot = groundFoot(slot, 'near', NEAR_STEP);
slot = bothHands(slot, [slot.x - 0.34, 0.44], 336);

const contact: Pose = { ...turned(contactPose), racketFront: true };
// Just before contact the head still lags, low and behind, so the last
// stretch into the ball rises: low to high, the fastest part of the swing.
let pre = mix(slot, contact, 0.7);
pre = toeDown(pre, 'far', FAR_TOE, 66);
pre = groundFoot(pre, 'near', NEAR_STEP);
pre = bothHands(pre, [C[0] - 0.3, C[1] - 0.34], 420);

// ── The forward swing, from rest to the ball ──
// The racket head runs along a smooth curve through the sunk, slot, pre and
// contact heads, and it ACCELERATES the whole way: its distance along the
// curve grows with the square of the time (a constant push from rest), so
// it is fastest at the ball. Keys sit at fractions of the curve, the body
// blended between the four poses and the feet put back on their spots.
const SWING = 0.85;
const swingPoses = [sunk, slot, pre, contact];
const swingFeet = [86, 80, 66, 58];
const headOf = (pose: Pose): Point => sweetSpot(pose);
const knots = swingPoses.map(headOf);
/** Catmull-Rom through the knots, the ends doubled: span i, u in [0, 1]. */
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
// The curve's length, sampled finely: [span, u, length so far].
const samples: Array<[number, number, number]> = [[0, 0, 0]];
for (let i = 0; i < knots.length - 1; i++) {
  for (let k = 1; k <= 60; k++) {
    const [, , before] = samples[samples.length - 1]!;
    const a = curve(i, (k - 1) / 60);
    const b2 = curve(i, k / 60);
    samples.push([i, k / 60, before + Math.hypot(b2[0] - a[0], b2[1] - a[1])]);
  }
}
const total = samples[samples.length - 1]![2];
/** The swing's pose a fraction `f` of the way along the head's curve. */
function swingAt(f: number): Pose {
  const want = f * total;
  const at = samples.find((s2) => s2[2] >= want - 1e-9) ?? samples[samples.length - 1]!;
  const [i, u] = at;
  let pose = mix(swingPoses[i]!, swingPoses[i + 1]!, u);
  pose = toeDown(pose, 'far', FAR_TOE, swingFeet[i]! + (swingFeet[i + 1]! - swingFeet[i]!) * u);
  pose = groundFoot(pose, 'near', NEAR_STEP);
  const angle = swingPoses[i]!.racket! + (swingPoses[i + 1]!.racket! - swingPoses[i]!.racket!) * u;
  return { ...bothHands(pose, curve(i, u), angle), racketFront: false };
}
// After it, one long slowing arc up and over the near shoulder, both hands
// still on the grip: the racket is never faster than at the ball.
let finish = turned(backhandFinish(0.33, { near: NEAR_STEP, far: FAR_TOE }));
finish = toeDown(finish, 'far', FAR_TOE, 40);

// Back to ready, the front foot stepping back; the racket comes over the top
// to the front, one full turn on from where it started, in one smooth move
// that is never as quick as the stroke.
const recover = turned(ready(0.07, 0.79, 84));
const hop = turned(splitUp(0.07));
const hopHands = bothHands(hop, [hop.x + 0.66, 1.4], 128 + 360);

const p = d.player({ racket: true });
p.at(0, land)
  .move(0.34, turn, { keys: 1, ease: 'in', layerAt: 0.5 })
  .move(0.8, unit, { keys: 2, ease: 'out' })
  .move(1.25, loaded, { keys: 4, lift: 0.07 })
  .move(T_CONTACT - SWING, sunk, { keys: 1 });
// From rest (the first segment eases in), then distance ∝ time².
const FRACTIONS = [0.06, 0.16, 0.3, 0.47, 0.66, 0.84];
p.move(T_CONTACT - SWING * (1 - Math.sqrt(FRACTIONS[0]!)), swingAt(FRACTIONS[0]!), {
  keys: 0,
  ease: 'in',
});
for (const f of FRACTIONS.slice(1)) p.at(T_CONTACT - SWING * (1 - Math.sqrt(f)), swingAt(f));
p.at(T_CONTACT, contact)
  .move(T_CONTACT + 0.7, finish, { keys: 5, ease: 'out' })
  .move(T_CONTACT + 1.26, recover, { keys: 5, lift: 0.06 })
  .move(T_WALL - 0.02, hopHands, { keys: 2, ease: 'out', lift: 0.03 })
  .loop({ keys: 4, ease: 'in', lift: 0.02 });

// ── The ball ──
const b = d.ball('tennis');
// Loop time 0 falls in the flight from the wall to the bounce.
const fromWall = (tau: number): Point => {
  const real = tau / SLOW;
  return [
    shot.wall[0] - 0.7 * VX * real,
    shot.wall[1] + shot.vyWall * real - (G * real * real) / 2,
  ];
};
const start = fromWall(D - T_WALL);
b.at(0, start)
  .bounce(T_BOUNCE, shot.bounceX)
  .fly(T_CONTACT, C)
  .fly(T_WALL, shot.wall)
  .fly(D, start);

// Step 3 the two-handed backhand (from the landing on), step 4 back to the
// mark for the next ball, one bounce. Step 1 (the grip, 5–6 m back) holds
// all loop; it has no moment of its own.
d.cue(0, 2).cue(T_CONTACT + 0.7, 3);
// The still: the ball on the strings in front of the body, both hands on the grip.
d.poster(T_CONTACT);

export default d.build();
