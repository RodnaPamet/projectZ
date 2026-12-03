/**
 * tn-serve-toss: the serve toss onto a target ring.
 *
 * The player stands side-on in a serving stance, no racket, a target ring on
 * the court just in front of the front foot. The ball hand rests on the front
 * thigh; the arm lifts straight, lets the ball go as the hand passes eye
 * level and keeps rising until it points at the ball, while the hitting hand
 * goes up behind the head. The arm stays up as the ball peaks and drops onto
 * the ring. It bounces; the player leans in, catches it palm up as it falls
 * back, brings it back to the thigh and sets for the next toss.
 *
 * The player faces LEFT, not right as the brief says: a right-hander's
 * tossing (left) arm and front (left) foot face the camera only when the
 * player faces left, so the arm the drill is about is drawn in front at full
 * strength and the hitting hand really is behind the head. Facing right, the
 * toss would be the dim far arm, or the player a left-hander.
 *
 * Real time, no slow motion. The ball leaves the fingers at eye level
 * (1.48 m) as the straight arm passes just above horizontal: there the hand
 * moves almost straight up, so the ball leaves along the hand's own path
 * and at its speed (5 m/s), and the arm decelerates after, which is what
 * lets it go. It rises 0.51 s to 2.75 m (a little above the racket's
 * reach, as the tip says; the brief's 3 m would not fit the frame) and
 * falls 0.74 s onto the ring's centre, 0.38 m in front of the front toe. It bounces with e = 0.75
 * to 1.58 m and is caught at chest height on its way down, the hand giving
 * with it. The brief resets with a hidden new ball; catching the bounce keeps
 * the one ball in sight all loop. The loop is 3.7 s, not 4: the toss, the
 * bounce and the catch take what they take, then a short set.
 *
 * Steps: 1 the stance and the ring (the set at the start and the end), 2 the
 * lift and the release, 3 the arm held up while the ball drops onto the ring
 * (and the catch). Step 4, the catch at full stretch, is a variant the loop
 * does not show.
 *
 * The view is 6.7 m wide: the toss's top must fit under the frame's top
 * (0.45 · the width). Nothing is compressed. The poster is the ball at its
 * top, the tossing arm pointing at it, the ring below.
 */
import { BALL_RADIUS, type Point } from '../../../../src/lib/drills/motion';
import { armTo, groundFoot, jointsOf, toeDown } from '../../ik';
import { G, drill, type Pose } from '../../kit';

const D = 3.7;
const R = BALL_RADIUS.tennis;

/** Facing left: a right-hander's tossing (left) arm and front (left) foot are the near ones. */
const FACING = -1;
const FRONT = -0.23; // the front (near) foot's ankle
const BACK = 0.25; // the back (far) foot's ankle
const TARGET = -0.78; // the ring's centre, 0.38 m in front of the front toe
const APEX = 2.75; // the toss's top, a little above the racket's reach

const d = drill({ duration: D, view: [-3.75, 2.95], surface: 'hard' });
d.prop({ kind: 'target', x: TARGET });

function body(x: number, y: number, a: Partial<Pose>): Pose {
  return {
    x,
    y,
    facing: FACING,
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
    ...a,
  };
}

const planted = (p: Pose) => groundFoot(groundFoot(p, 'near', FRONT), 'far', BACK);

/** The tossing arm straight (a 4° natural bend) at `theta`. */
const tossArm = (p: Pose, theta: number): Pose => ({
  ...p,
  nearUpperArm: theta,
  nearForearm: theta + 4,
});

/** Where the ball sits in the tossing hand: on the palm side of the fingers. */
const HOLD = 0.085;
function inHand(pose: Pose): Point {
  const j = jointsOf(pose);
  const f = (pose.nearForearm * Math.PI) / 180;
  return [j.nearHand[0] + pose.facing * HOLD * Math.cos(f), j.nearHand[1] + HOLD * Math.sin(f)];
}

/** The tossing arm placed so the ball in its hand is at `ball`. */
function handAt(pose: Pose, ball: Point): Pose {
  let p = pose;
  for (let i = 0; i < 12; i++) {
    const now = inHand(p);
    const hand = jointsOf(p).nearHand;
    p = armTo(p, 'near', [hand[0] + ball[0] - now[0], hand[1] + ball[1] - now[1]]);
  }
  return p;
}

/** The angle at which the straight arm brings the ball in its fingers to eye level. */
function eyeLevelAngle(p: Pose): number {
  const eye = jointsOf(p).head[1] - 0.03;
  let lo = 60;
  let hi = 150;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (inHand(tossArm(p, mid))[1] < eye) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

// ── Poses ──
// Set: the ball hand on the front thigh, the hitting arm hanging.
const stance = tossArm(
  planted(body(0, 0.845, { torso: 3, head: 16, farUpperArm: -6, farForearm: 2 })),
  12,
);

// Release: the arm long, the ball in its fingers at eye level; the hitting arm swings back.
let release = planted(body(-0.09, 0.83, { torso: 1, head: -22, farUpperArm: -50, farForearm: 72 }));
release = tossArm(release, eyeLevelAngle(release));

// Top: the tossing arm up, pointing at the ball; the hitting hand up behind the head.
let top = planted(body(-0.1, 0.825, { torso: -2, head: -38, farUpperArm: -102, farForearm: 168 }));
top = tossArm(top, 154);

// ── The ball: released at eye level, up to APEX, down onto the target ──
const T_LIFT = 0.3;
const T_R = 0.6;
const P_R = inHand(release);
const up = Math.sqrt(2 * G * (APEX - P_R[1])) / G;
const down = Math.sqrt((2 * (APEX - R)) / G);
const T_APEX = T_R + up;
const T_LAND = T_APEX + down;
const vxIn = (TARGET - P_R[0]) / (up + down);
const vOut = 0.75 * G * down;
const T_BOUNCE_TOP = T_LAND + vOut / G;
// Caught palm up as it drops back from the bounce, at chest height.
const CATCH_Y = 1.25;
const T_CATCH = T_BOUNCE_TOP + Math.sqrt((2 * (R + (vOut * vOut) / (2 * G) - CATCH_Y)) / G);
const bounceAt = (t: number): Point => {
  const tau = t - T_LAND;
  return [TARGET + 0.8 * vxIn * tau, R + vOut * tau - (G * tau * tau) / 2];
};
const CATCH = bounceAt(T_CATCH);

const watchUp = { ...top, head: -46 };
const watchDown = { ...top, head: 26, torso: 1 };

// After the landing the arm comes down close to the body, out of the
// bounce's way, and the body leans in; then the hand goes forward under the
// ball and catches it palm up as it drops.
let gather = body(-0.12, 0.825, { torso: 12, head: -6, farUpperArm: -20, farForearm: 30 });
gather = groundFoot(gather, 'near', FRONT);
gather = toeDown(gather, 'far', BACK + FACING * 0.17, 80);
gather = armTo({ ...gather, nearUpperArm: 40, nearForearm: 120 }, 'near', [-0.42, 1.12]);

let wait = body(-0.17, 0.815, { torso: 25, head: 18, farUpperArm: 6, farForearm: 36 });
wait = groundFoot(wait, 'near', FRONT);
wait = toeDown(wait, 'far', BACK + FACING * 0.17, 72);
wait = handAt({ ...wait, nearUpperArm: 80, nearForearm: 100 }, [CATCH[0] + 0.01, CATCH[1] - 0.03]);
let caught = { ...wait, torso: 26, head: 28 };
caught = handAt(caught, CATCH);

const T_SET = T_CATCH + 0.5;
const p = d.player();
p.at(0, stance)
  .hold(T_LIFT)
  .move(T_R, release, { keys: 3, ease: 'in' })
  .move(T_R + 0.24, top, { keys: 2, ease: 'out' })
  .move(T_APEX, watchUp, { keys: 1 })
  .move(T_LAND, watchDown, { keys: 1 })
  .move(T_LAND + 0.45, gather, { keys: 2, ease: 'in' })
  .move(T_CATCH - 0.1, wait, { keys: 2, ease: 'out' })
  .move(T_CATCH, caught, { keys: 0, ease: 'linear' })
  .move(T_SET, stance, { keys: 3, ease: 'out' })
  .loop();

const b = d.ball('tennis');
b.at(0, inHand(stance)).hold(T_LIFT);
for (let t = T_LIFT + 1 / 30; t < T_R - 1e-6; t += 1 / 30) b.at(t, inHand(p.poseAt(t)));
b.at(T_R, P_R).bounce(T_LAND, TARGET).fly(T_CATCH, CATCH);
for (let t = T_CATCH + 1 / 30; t < T_SET - 1e-6; t += 1 / 30) b.at(t, inHand(p.poseAt(t)));
b.at(T_SET, inHand(stance)).hold(D);

d.cue(0, 0)
  .cue(T_LIFT, 1)
  .cue(T_R + 0.24, 2)
  .cue(T_SET, 0);
d.poster(T_APEX);

export default d.build();
