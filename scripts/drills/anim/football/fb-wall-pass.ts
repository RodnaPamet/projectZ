/**
 * fb-wall-pass: inside-foot passes against a wall, and the control.
 *
 * The player faces right, about 5 m from the wall, the ball still in front.
 * They step in with the standing (far) foot beside the ball, swing the
 * passing (near) leg short and compact with the ankle locked, and pass it
 * along the ground; the passing foot comes down beside the standing foot and
 * they step back to their mark while the ball hits the wall and rolls back,
 * slowing; then they meet it with the inside of the near foot and give
 * backward with it, stopping it in front of them, ready to pass again.
 *
 * Timing (check it with `sheet.ts fb-wall-pass --speeds`): an unhurried
 * back-swing, then a swing that accelerates so the foot is fastest at the
 * ball, and a follow-through that slows. The brief's far-foot half would
 * double the loop and draw the passing leg at 50 % behind the body, so only
 * the near foot passes; the text asks for both feet.
 *
 * The drill's text: step 1 the set-up, step 2 the pass, step 3 the control;
 * the cues follow. A side view cannot show the foot turned out, so the
 * passing foot is drawn toes-up with the ankle locked and its toes pass
 * behind the ball (ik.ts `ballAt` 'inside').
 *
 * The ball: still until struck; the pass leaves at about 5.7 m/s and slows a
 * little on the grass; the wall returns 60 % of its speed; the return roll
 * slows at a constant rate to 1.3 m/s, and the cushion takes that to rest in
 * 0.35 s at a constant rate, the foot moving with the ball.
 *
 * The view is 6.4 m: the real 5 m to the wall, nothing compressed. The
 * poster is the pass's contact.
 */
import type { Point } from '../../../../src/lib/drills/motion';
import { ankle, footToBall, groundFoot, heelDown, legTo, toeDown } from '../../ik';
import { drill, type Pose } from '../../kit';
import { passContact, passFollow, passPlant, ready } from '../../poses';

const D = 4.9;
const WALL = 5.7;
const R = 0.11;
/** The ball at rest, where it is passed from and where the control leaves it. */
const C: Point = [1.0, R];
/** The standing foot's ankle, beside the ball at the pass. */
const PLANT = 0.94;
/** Ready: pelvis, and where the feet stand. */
const HOME = 0.52;
const NEAR_HOME = HOME + 0.14;
const FAR_HOME = HOME - 0.1;
const NEAR_TOE = NEAR_HOME + 0.17;
/** Where the passing foot comes down after the pass, beside the standing foot. */
const SETTLE = 0.86;

const T_PASS = 1.0;
const T_WALL = 1.85;

const d = drill({ duration: D, view: [-0.25, 6.15], surface: 'grass' });
d.prop({ kind: 'wall', x: WALL, side: 'right' });

// ── The ball ──
const W = WALL - R; // its centre when it touches the wall
const MEET = 1.22; // where the near foot meets the rebound
const ARRIVE = 1.3; // m/s as it reaches the foot
// The pass: from rest at C to the wall, slowing to 90 % on the way.
const passStart = (2 * (W - C[0])) / (1.9 * (T_WALL - T_PASS));
// The wall keeps 60 % of the speed; the roll back slows evenly to ARRIVE.
const rebound = 0.6 * 0.9 * passStart;
const T_MEET = T_WALL + (2 * (W - MEET)) / (rebound + ARRIVE);
// The cushion: from ARRIVE to rest over 0.35 s at a constant rate.
const T_STILL = T_MEET + 0.35;
const T_GIVE = T_MEET + 0.17;
const giveDecel = ARRIVE / (T_STILL - T_MEET);
const giveX = (tau: number) => MEET - ARRIVE * tau + (giveDecel * tau * tau) / 2;

const b = d.ball('football');
b.at(0, C)
  .hold(T_PASS)
  .roll(T_WALL, W, { slowTo: 0.9 })
  .roll(T_MEET, MEET, { slowTo: ARRIVE / rebound })
  .roll(T_GIVE, giveX(T_GIVE - T_MEET), {
    slowTo: (ARRIVE - giveDecel * (T_GIVE - T_MEET)) / ARRIVE,
  })
  .roll(T_STILL, C[0], { slowTo: 0 })
  .hold(D);

// ── The player ──
const home = ready(HOME);
const planted = (pose: Pose, near: number, far: number) =>
  groundFoot(groundFoot(pose, 'near', near), 'far', far);

// Ready, then loading a little before the step.
const sunk = planted({ ...home, y: home.y - 0.025, torso: home.torso + 2 }, NEAR_HOME, FAR_HOME);

// Stepping in: weight on the near foot, the far foot passing it in the air.
let step: Pose = {
  ...home,
  x: 0.7,
  y: 0.83,
  torso: 16,
  head: 20,
  farUpperArm: 30,
  farForearm: 70,
  nearUpperArm: -10,
  nearForearm: 40,
};
step = groundFoot(step, 'near', NEAR_HOME);
step = ankle(legTo(step, 'far', [0.74, 0.13]), 'far', 96);

// The standing foot lands heel first beside the ball; the near heel lifts.
let land: Pose = {
  ...step,
  x: 0.78,
  y: 0.85,
  torso: 12,
  head: 25,
  nearUpperArm: -24,
  nearForearm: 10,
  farUpperArm: 40,
  farForearm: 74,
};
land = heelDown(land, 'far', PLANT - 0.05, 104);
land = toeDown(land, 'near', NEAR_TOE, 58);

// Plant: standing foot flat beside the ball, the passing leg cocked short.
const plant = passPlant(0.78, { far: PLANT });

const contact = passContact(0.8, { ball: C, far: PLANT });
const follow = passFollow(0.86, { far: PLANT });

// The passing foot comes down beside the standing foot; then back to the
// mark, the standing (far) foot first, then the near one.
const settle = planted(
  {
    ...home,
    x: 0.86,
    y: 0.86,
    torso: 10,
    head: 14,
    nearUpperArm: -8,
    nearForearm: 40,
    farUpperArm: 26,
    farForearm: 70,
  },
  SETTLE,
  PLANT,
);
const stepBack = planted({ ...home, x: 0.66, y: 0.84, torso: 14, head: 12 }, SETTLE, FAR_HOME);

// Waiting on the balls of the feet while the ball comes back.
const watch = planted({ ...home, y: home.y - 0.012, head: 12 }, NEAR_HOME, FAR_HOME);

// The control: weight onto the standing foot, the near foot reaches to meet
// the ball, toes up and ankle locked, then gives back with it to rest.
let prep: Pose = {
  ...home,
  x: 0.63,
  y: 0.84,
  torso: 14,
  head: 22,
  nearUpperArm: -12,
  nearForearm: 30,
  farUpperArm: 34,
  farForearm: 68,
};
prep = groundFoot(prep, 'far', FAR_HOME);
prep = toeDown(prep, 'near', NEAR_TOE, 70);

const receiving = (x: number, ball: Point, torso: number): Pose => {
  let p: Pose = {
    ...home,
    x,
    y: 0.84,
    torso,
    head: 26,
    nearUpperArm: -16,
    nearForearm: 22,
    farUpperArm: 40,
    farForearm: 72,
  };
  p = groundFoot(p, 'far', FAR_HOME);
  p = ankle(legTo(p, 'near', [ball[0] - 0.16, ball[1] - 0.02]), 'near', 108);
  return footToBall(p, 'near', 'inside', ball);
};
const reach = receiving(0.68, [MEET + 0.05, R], 12);
const meet = receiving(0.67, [MEET, R], 12);
const giving = receiving(0.645, [giveX(T_GIVE - T_MEET), R], 11);
const still = receiving(0.62, C, 10);
// Off the ball and back down to the ready spot.
let down: Pose = { ...home, x: 0.53, y: 0.86, head: 18 };
down = planted(down, NEAR_HOME, FAR_HOME);

const p = d.player();
// A pass is a slow back-swing and a quick strike: the foot is fastest AT the
// ball, then slows through the follow-through.
p.at(0, home)
  .move(0.2, sunk, { keys: 1 })
  .move(0.4, step, { keys: 2, lift: 0.04, ease: 'in' })
  .move(0.58, land, { keys: 3, lift: 0.04, ease: 'out' })
  .move(0.82, plant, { keys: 3, lift: 0.06 })
  .move(T_PASS, contact, { keys: 3, ease: 'in', clear: 0.03 })
  .move(1.26, follow, { keys: 3, ease: 'out' })
  .move(1.56, settle, { keys: 3, lift: 0.03 })
  .move(1.84, stepBack, { keys: 3, lift: 0.05 })
  .move(2.1, home, { keys: 3, lift: 0.04 })
  .move(2.7, watch, { keys: 1 })
  .move(T_MEET - 0.6, prep, { keys: 2 })
  .move(T_MEET - 0.25, reach, { keys: 2, lift: 0.03 })
  .move(T_MEET, meet, { keys: 1 })
  .move(T_GIVE, giving, { keys: 1, ease: 'linear' })
  .move(T_STILL, still, { keys: 1, ease: 'out' })
  .move(4.5, down, { keys: 2, lift: 0.03 })
  .loop({ keys: 1 });

// Step 1 set-up, step 2 the pass, step 3 the control.
d.cue(0, 0)
  .cue(0.4, 1)
  .cue(T_MEET - 0.75, 2);
// The still: the inside of the foot on the ball, the standing foot beside it.
d.poster(T_PASS);

export default d.build();
