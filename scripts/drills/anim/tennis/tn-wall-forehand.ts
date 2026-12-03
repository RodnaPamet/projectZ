/**
 * tn-wall-forehand: a forehand against a wall.
 *
 * The player faces right with a racket, about 6 m from the wall (the text:
 * "stand 5–6 m back"). The ball comes back off the wall and bounces once; the player
 * split-steps as it hits the wall, turns with the racket head up, lets the
 * head drop low behind, steps in with the front (far) foot, swings low to
 * high with the weight moving forward, meets the ball in front at waist
 * height, finishes over the shoulder and recovers to ready.
 *
 * The racket circles once per stroke (up and back, down, forward, over the
 * shoulder, back over the top), so its angle grows by 360° over the loop; the
 * format allows a seam of whole turns.
 *
 * The ball is solved, not drawn: an easy 8 m/s shot rising off the strings
 * (the text: "half pace"), a wall that keeps 72 % of the speed, a court
 * bounce that keeps 78 % of the vertical and 80 % of the horizontal speed,
 * and the shot's lift chosen so the ball comes back through the very same
 * contact point. That real rally (about 1.6 s) is slowed to the 3.5 s loop,
 * flights falling with g / SLOW².
 *
 * Timing (check it with `sheet.ts tn-wall-forehand --speeds`): the take-back
 * is unhurried and done as the ball bounces, the racket waits loaded, the
 * forward swing accelerates so the racket head is fastest at the ball, and
 * the follow-through slows all the way to the finish. The brief's two
 * forehands per loop would only repeat the same stroke; one is shown.
 *
 * The view is 7.4 m: the real 6 m to the wall, nothing compressed. The
 * poster is the contact.
 */
import { BALL_RADIUS, type Point } from '../../../../src/lib/drills/motion';
import { armTo, groundFoot, jointsOf, racketTo, sweetSpot, toeDown } from '../../ik';
import { drill, mix, type Pose } from '../../kit';
import { forehandContact, forehandFinish, splitUp, tennisReady } from '../../poses';

const D = 3.5;
const WALL = 6.1;
/** The drawn tennis ball: it touches the wall and the court at its radius. */
const R = BALL_RADIUS.tennis;
const G = 9.81;

/** The back (near) foot stays here all stroke; the front (far) foot steps in and back. */
const NEAR = 0.0;
const NEAR_TOE = NEAR + 0.17;
const FAR_READY = 0.14;
const FAR_STEP = 0.52;

// ── Contact first: the ball is solved through the racket's sweet spot ──
const contactPose = forehandContact(0.3, { near: NEAR_TOE, far: FAR_STEP });
const C = sweetSpot(contactPose);

/** One real rally from C: to the wall, down to the court, back up through C. */
function rally(vx: number, vy: number) {
  const wallX = WALL - R;
  const t1 = (wallX - C[0]) / vx;
  const wallY = C[1] + vy * t1 - (G * t1 * t1) / 2;
  const vyWall = vy - G * t1;
  // From the wall down to the court: wallY + vyWall·t − g·t²/2 = R.
  const t2 = (vyWall + Math.sqrt(vyWall * vyWall + 2 * G * (wallY - R))) / G;
  const bounceX = wallX - 0.72 * vx * t2;
  const vyUp = -0.78 * (vyWall - G * t2);
  const t3 = (bounceX - C[0]) / (0.8 * 0.72 * vx);
  const arriveY = R + vyUp * t3 - (G * t3 * t3) / 2;
  return { t1, t2, t3, vyWall, wall: [wallX, wallY] as Point, bounceX, arriveY };
}

// The lift that brings the ball back through C (more lift, higher arrival).
const VX = 8;
let lo = 0;
let hi = 7;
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

const d = drill({ duration: D, view: [-0.9, 6.5], surface: 'hard', slow: SLOW });
d.prop({ kind: 'wall', x: WALL, side: 'right', height: 3 });

// ── The player ──

/** One more turn of the racket: the stroke has circled it once. */
const turned = (pose: Pose): Pose => ({ ...pose, racket: pose.racket! + 360 });

/** The racket's throat, where the free hand holds it: 0.30 up the racket from the grip. */
function throatOf(pose: Pose): Point {
  return jointsOf(pose).racket!.throat;
}

/** Ready, racket in front in both hands, on the balls of the feet. */
function ready(x: number, y: number, heels: number): Pose {
  const p = { ...tennisReady(x, { near: NEAR, far: FAR_READY }), y };
  return toeDown(toeDown(p, 'near', NEAR_TOE, heels), 'far', FAR_READY + 0.17, heels);
}

const land = ready(0.06, 0.765, 80);

// Unit turn, in two halves so the racket never crosses the face. First the
// racket comes up in front with both hands on it, its head well ahead of
// the face, as the shoulders begin to turn and the weight settles back.
let unitUp: Pose = { ...land, x: 0.05, y: 0.78, torso: 12, head: 5 };
unitUp = groundFoot(unitUp, 'near', NEAR);
unitUp = toeDown(unitUp, 'far', FAR_READY + 0.17, 78);
unitUp = racketTo(unitUp, [unitUp.x + 0.42, 1.5], 186);
unitUp = armTo(unitUp, 'far', throatOf(unitUp));

// Then the hands take it back past the hip, the racket pointing back and up
// with its head behind the hands (an upright racket carried back at chest
// height would sweep across the face); the free hand lets go and points at
// the coming ball.
let unit: Pose = { ...unitUp, x: 0.03, y: 0.79, torso: 9, head: 4 };
unit = groundFoot(unit, 'near', NEAR);
unit = toeDown(unit, 'far', FAR_READY + 0.17, 70);
unit = racketTo(unit, [unit.x - 0.62, 1.27], 240);
unit = armTo(unit, 'far', [unit.x + 0.44, 1.24]);

// Loaded: the front foot has stepped in, the weight still back over the back
// foot, the racket head dropped behind and below the coming ball. A short
// wait here, as the ball comes up off the bounce.
let loaded: Pose = { ...unit, x: 0.08, y: 0.775, torso: 9, head: 7 };
loaded = groundFoot(loaded, 'near', NEAR);
loaded = groundFoot(loaded, 'far', FAR_STEP);
loaded = racketTo(loaded, [loaded.x - 0.68, 0.74], 300);
loaded = armTo(loaded, 'far', [loaded.x + 0.48, 1.22]);

// The slot: hips start forward, the racket head at its lowest, the back heel rising.
let slot: Pose = { ...loaded, x: 0.13, y: 0.78, torso: 8, head: 9 };
slot = toeDown(slot, 'near', NEAR_TOE, 80);
slot = groundFoot(slot, 'far', FAR_STEP);
slot = racketTo(slot, [slot.x - 0.36, 0.46], 336);
slot = armTo(slot, 'far', [slot.x + 0.34, 1.14]);

/** A body between two poses, its feet put back where both have them. */
function between(a: Pose, b: Pose, s: number, nearHeel: number): Pose {
  let pose = mix(a, b, s);
  pose = toeDown(pose, 'near', NEAR_TOE, nearHeel);
  return groundFoot(pose, 'far', FAR_STEP);
}

const contact = turned(contactPose);
// Just before contact the head still lags, low and behind, so the last
// stretch into the ball rises: low to high, the fastest part of the swing.
let pre = between(slot, contact, 0.7, 66);
pre = racketTo(pre, [C[0] - 0.45, C[1] - 0.32], 422);
// After it, one long slowing arc up and over the far shoulder: the racket
// is never faster than at the ball.
const finish = turned(forehandFinish(0.33, { near: NEAR_TOE, far: FAR_STEP }));

// Back to ready, the front foot stepping back; the racket comes over the top
// to the front, one full turn on from where it started: first the free hand
// catches it at the throat in front of the chest, then both bring it down.
const recover = turned(ready(0.06, 0.79, 84));
let catchIt: Pose = { ...mix(finish, recover, 0.45), torso: 8 };
catchIt = toeDown(catchIt, 'near', NEAR_TOE, 66);
catchIt = groundFoot(catchIt, 'far', FAR_STEP);
catchIt = racketTo(catchIt, [catchIt.x + 0.32, 1.62], 516);
catchIt = armTo(catchIt, 'far', throatOf(catchIt));
const hop = turned(splitUp(0.06));

// The take-back is slow and the forward swing fast: in a real forehand the
// racket head travels 3 to 5 times faster into the ball than it went back.
const p = d.player({ racket: true });
p.at(0, land)
  .move(0.17, unitUp, { keys: 1, ease: 'in' })
  .move(0.62, unit, { keys: 3, ease: 'out' })
  .move(1.3, loaded, { keys: 4, lift: 0.07 })
  .move(T_CONTACT - 0.34, slot, { keys: 1, ease: 'in' })
  .move(T_CONTACT - 0.1, pre, { keys: 2, ease: 'linear' })
  .move(T_CONTACT, contact, { keys: 1, ease: 'linear' })
  .move(T_CONTACT + 0.7, finish, { keys: 5, ease: 'out' })
  .move(T_CONTACT + 0.92, catchIt, { keys: 2, ease: 'in' })
  .move(T_CONTACT + 1.12, recover, { keys: 5, lift: 0.06, ease: 'out' })
  .move(T_WALL - 0.02, hop, { keys: 2, ease: 'out', lift: 0.03 })
  .loop({ keys: 4, ease: 'in', lift: 0.02 });

// ── The ball ──
const b = d.ball('tennis');
// Loop time 0 falls in the flight from the wall to the bounce.
const fromWall = (tau: number): Point => {
  const real = tau / SLOW;
  return [
    shot.wall[0] - 0.72 * VX * real,
    shot.wall[1] + shot.vyWall * real - (G * real * real) / 2,
  ];
};
const start = fromWall(D - T_WALL);
b.at(0, start)
  .bounce(T_BOUNCE, shot.bounceX)
  .fly(T_CONTACT, C)
  .fly(T_WALL, shot.wall)
  .fly(D, start);

// Step 1 ready on the mark, step 2 the forehand, step 3 back to the mark.
d.cue(0, 0)
  .cue(0.18, 1)
  .cue(T_CONTACT + 0.62, 2);
// The still: the ball on the strings in front of the body.
d.poster(T_CONTACT);

export default d.build();
