/**
 * fb-half-volley: drop the ball, plant beside it, strike it with the laces
 * the moment it leaves the grass, then stop the rebound and go back to the mark.
 *
 * The player faces right toward a wall, holding the ball out at waist height
 * in front of the kicking (near) foot, the pelvis well behind it, and lets it
 * drop. As it falls the standing (far) foot steps up, heel first, beside where
 * it will land; then the kicking leg draws back, heel toward the buttock, toes
 * down. The ball bounces and 0.045 s later (8 cm off the grass) the laces meet
 * it, knee and head over it, ankle locked; a low follow-through carries the
 * player onto the kicking foot. The ball meets the wall below the waist and
 * comes back with two short bounces and a roll; the player stops it under the
 * sole, lifts the foot up and back off it and puts it down behind it, bends
 * (a hip hinge, the ball out in front of the toes so the knees stay behind
 * it), lifts the ball up in front of the knees to the waist, and walks back to
 * the mark in four short steps.
 *
 * Physics, in slow motion 1.25× (flights fall with g / 1.25²): dropped from
 * 0.96 m, a bounce that keeps 60 % of the speed (grass), a strike of 12.5 m/s
 * real (10 m/s on screen) leaving 13° up, at most 0.6 m high, meeting the
 * wall at 0.5 m; the wall keeps 55 %; each bounce back keeps half the vertical
 * and 80 % of the horizontal speed; the roll slows to 1.1 m/s at the sole.
 *
 * Distances: the text's 10 m (the brief's 8 m) is drawn as 5.4 m from the
 * strike to the wall, so the view fits the 9 m one-figure rule; it is 7.6 m.
 *
 * Deviations from the brief: the wall is closer (above); the loop is 5.8 s,
 * not 7 (nothing in the brief needs the extra wait); a side view cannot show
 * the standing foot BESIDE the ball, so it lands just behind it, toes at the
 * ball's back; the rebound bounces twice before it rolls (it meets the wall
 * at 0.5 m moving down); the brief's "back in the start pose" is four short
 * backward steps with the ball at the waist.
 *
 * Timing (sheet.ts fb-half-volley --speeds): the pelvis only moves forward
 * through the drop, the step and the strike; the step lands before the
 * backswing starts (one foot at a time); the backswing takes 0.2 s (the
 * kicking ankle at most 5.8 m/s), a short stillness when loaded, then the
 * swing accelerates so the ankle is fastest at the ball (10.6 m/s on screen)
 * and the follow-through slows.
 */
import { BALL_RADIUS, type Point } from '../../../../src/lib/drills/motion';
import { ankle, armTo, ballAt, footToBall, groundFoot, heelDown, legTo, toeDown } from '../../ik';
import { drill, type Pose } from '../../kit';

const D = 5.8;
const SLOW = 1.25;
const R = BALL_RADIUS.football;
/** The wall's face: about 5.4 m from the strike (the text's 10 m drawn closer). */
const WALL = 5.85;

const d = drill({ duration: D, view: [-1.2, 6.4], surface: 'grass', slow: SLOW });
d.prop({ kind: 'wall', x: WALL, side: 'right' });
const g = d.gravity;

function body(x: number, y: number, angles: Partial<Pose>): Pose {
  return {
    x,
    y,
    facing: 1,
    torso: 6,
    head: 10,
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
    ...angles,
  };
}

/**
 * The pelvis height that puts the shoulder `arm` metres from a hand target,
 * for a body at pelvis x leaning `torso` degrees: how low a bend must go.
 */
function bendTo(x: number, torso: number, hand: Point, arm = 0.55): number {
  const sx = x + 0.48 * Math.sin((torso * Math.PI) / 180);
  const dx = hand[0] - sx;
  return hand[1] + Math.sqrt(arm * arm - dx * dx) - 0.48 * Math.cos((torso * Math.PI) / 180);
}

/** Both hands on the ball's sides, a little under its middle. */
function hands(p: Pose, ball: Point, under = 0.04): Pose {
  p = armTo(p, 'near', [ball[0] - 0.02, ball[1] - under]);
  return armTo(p, 'far', [ball[0] + 0.02, ball[1] - under + 0.01]);
}

// ── The ball's drop and the strike ──
/** The mark: the pelvis, and the feet a little apart, the kicking (near) foot level with it. */
const X0 = -0.05;
const NEAR0 = -0.01;
const FAR0 = -0.12;
const HOLD: Point = [0.38, 0.96];
const T_DROP = 0.4;
const T_BOUNCE = T_DROP + Math.sqrt((2 * (HOLD[1] - R)) / g);
const E = 0.6;
const vUp = E * g * (T_BOUNCE - T_DROP);
const T_K = T_BOUNCE + 0.045;
const KICK: Point = [HOLD[0], R + vUp * (T_K - T_BOUNCE) - (g * (T_K - T_BOUNCE) ** 2) / 2];
/** The standing foot's ankle, beside the ball and a little behind it. */
const PLANT = HOLD[0] - 0.26;
/** The step lands, and the top of the backswing: a calm backswing, a quick swing through. */
const T_LAND = 0.64;
const T_LOADED = 0.84;

const feet0 = (p: Pose) => groundFoot(groundFoot(p, 'near', NEAR0), 'far', FAR0);
const start = hands(feet0(body(X0, 0.885, { torso: 9, head: 22 })), HOLD);
// Set: the weight onto the near foot, the far heel up, ready to step; the ball still held out.
let set = body(X0 + 0.02, 0.872, { torso: 11, head: 26 });
set = groundFoot(set, 'near', NEAR0);
set = hands(toeDown(set, 'far', FAR0 + 0.17, 66), HOLD);
// The hands open and come away as the ball drops (the near one back, the far one up and
// forward, where it balances the kick); the far foot pushes off its toe.
let letGo = body(X0 + 0.04, 0.866, { torso: 12, head: 30 });
letGo = groundFoot(letGo, 'near', NEAR0);
letGo = toeDown(letGo, 'far', FAR0 + 0.17, 52);
letGo = armTo(armTo(letGo, 'near', [0.23, 0.95]), 'far', [0.47, 1.06]);
// The standing foot lands heel first beside where the ball will bounce; the kicking heel
// rises. The pelvis stays well behind the falling ball, so the kicking thigh is never in its way.
let farLands = body(0.06, 0.852, {
  torso: 10,
  head: 32,
  nearUpperArm: -26,
  nearForearm: 4,
  farUpperArm: 50,
  farForearm: 82,
});
farLands = heelDown(farLands, 'far', PLANT - 0.05, 100);
farLands = toeDown(farLands, 'near', NEAR0 + 0.17, 62);
// Plant: the standing foot flat, the kicking leg back, heel toward the buttock, toes down.
let plant = body(PLANT - 0.04, 0.83, {
  torso: 8,
  head: 30,
  nearUpperArm: -46,
  nearForearm: -20,
  farUpperArm: 70,
  farForearm: 96,
  nearThigh: -22,
  nearShin: -108,
});
plant = ankle(plant, 'near', 36);
plant = groundFoot(plant, 'far', PLANT);
// The strike: knee and head over the ball, toes down, ankle locked.
let strike = body(PLANT + 0.03, 0.84, {
  torso: 12,
  head: 32,
  nearUpperArm: -50,
  nearForearm: -28,
  farUpperArm: 70,
  farForearm: 94,
  nearThigh: 12,
  nearShin: -2,
  nearFoot: 24,
});
strike = groundFoot(strike, 'far', PLANT);
strike = footToBall(strike, 'near', 'laces', KICK);
const C = ballAt(strike, 'near', 'laces');
// A low follow-through toward the wall; the standing heel comes up.
let follow = body(PLANT + 0.1, 0.86, {
  torso: 8,
  head: 18,
  nearUpperArm: -30,
  nearForearm: 0,
  farUpperArm: 50,
  farForearm: 80,
  nearThigh: 56,
  nearShin: 34,
});
follow = ankle(follow, 'near', 54);
follow = toeDown(follow, 'far', PLANT + 0.17, 58);
// Land on the kicking foot, heel first; the standing foot leaves the grass behind.
const LANDX = PLANT + 0.5;
let landing = body(LANDX - 0.16, 0.85, {
  torso: 10,
  head: 12,
  nearUpperArm: -16,
  nearForearm: 20,
  farUpperArm: 36,
  farForearm: 70,
});
landing = heelDown(landing, 'near', LANDX - 0.05, 104);
landing = ankle(legTo({ ...landing, farFoot: 40 }, 'far', [PLANT + 0.02, 0.25]), 'far', 72);
let landed = body(LANDX - 0.06, 0.845, {
  torso: 12,
  head: 12,
  nearUpperArm: -8,
  nearForearm: 30,
  farUpperArm: 30,
  farForearm: 70,
});
landed = groundFoot(landed, 'near', LANDX);
landed = ankle(legTo({ ...landed, farFoot: 60 }, 'far', [LANDX - 0.3, 0.21]), 'far', 100);
// The trailing foot comes down, toe first, then flat: ready for the rebound.
const READY_NEAR = LANDX;
const READY_FAR = LANDX - 0.22;
let farDown = body(LANDX - 0.08, 0.835, {
  torso: 14,
  head: 10,
  nearUpperArm: 6,
  nearForearm: 54,
  farUpperArm: 18,
  farForearm: 68,
});
farDown = toeDown(groundFoot(farDown, 'near', READY_NEAR), 'far', READY_FAR + 0.17, 62);
let ready = body(LANDX - 0.1, 0.83, {
  torso: 16,
  head: 10,
  nearUpperArm: 14,
  nearForearm: 72,
  farUpperArm: 10,
  farForearm: 66,
});
ready = groundFoot(groundFoot(ready, 'near', READY_NEAR), 'far', READY_FAR);

// ── The ball after the strike: low to the wall, back down and along the grass ──
const V_STRIKE = 10;
const toWall = (WALL - R - C[0]) / V_STRIKE;
const WALL_Y = 0.5;
const vy0 = (WALL_Y - C[1] + (g * toWall * toWall) / 2) / toWall;
const vyWall = vy0 - g * toWall;
const T_WALL = T_K + toWall;
/** The wall keeps 55 % of the speed; each bounce keeps half the vertical and 80 % of the horizontal. */
const vx1 = 0.55 * V_STRIKE;
const fall1 = (vyWall + Math.sqrt(vyWall * vyWall + 2 * g * (WALL_Y - R))) / g;
const B1 = WALL - R - vx1 * fall1;
const vy1 = 0.5 * (g * fall1 - vyWall);
const hop1 = (2 * vy1) / g;
const vx2 = 0.8 * vx1;
const B2 = B1 - vx2 * hop1;
const hop2 = hop1 * 0.5;
const vx3 = 0.8 * vx2;
const B3 = B2 - vx3 * hop2;
const T_B3 = T_WALL + fall1 + hop1 + hop2;
// It rolls in from B3, slowing; the sole meets it in front of the near foot.
const vRoll = 0.85 * vx3;
const TRAP: Point = [READY_NEAR + 0.4, R];
const ARRIVE = 1.1;
const T_TRAP = T_B3 + (2 * (B3 - TRAP[0])) / (vRoll + ARRIVE);

// The trap: the near sole on top of the ball, toes up.
let reach = body(READY_NEAR - 0.06, 0.85, {
  torso: 10,
  head: 30,
  nearUpperArm: -10,
  nearForearm: 30,
  farUpperArm: 30,
  farForearm: 70,
});
reach = groundFoot(reach, 'far', READY_FAR);
reach = ankle(legTo({ ...reach, nearFoot: 104 }, 'near', [TRAP[0] - 0.02, 0.3]), 'near', 112);
let trap = body(READY_NEAR - 0.04, 0.85, {
  torso: 10,
  head: 32,
  nearUpperArm: -10,
  nearForearm: 30,
  farUpperArm: 30,
  farForearm: 70,
});
trap = groundFoot(trap, 'far', READY_FAR);
trap = legTo({ ...trap, nearFoot: 104 }, 'near', [TRAP[0] - 0.1, 0.3]);
// The sole on top of the ball, toes up: it stops dead.
trap = footToBall(trap, 'near', 'sole', TRAP);

// Off the ball: the sole comes up and back off its top before the foot goes down behind it.
let off = body(READY_NEAR - 0.06, 0.855, {
  torso: 11,
  head: 32,
  nearUpperArm: -8,
  nearForearm: 32,
  farUpperArm: 26,
  farForearm: 66,
});
off = groundFoot(off, 'far', READY_FAR);
off = ankle(legTo({ ...off, nearFoot: 100 }, 'near', [TRAP[0] - 0.25, 0.32]), 'near', 104);

// ── The pick-up, and back to the mark ──
/** The near foot comes down well behind the ball, so the knee stays behind it in the bend. */
const STOP_NEAR = TRAP[0] - 0.4;
let footDown = body(STOP_NEAR - 0.12, 0.86, {
  torso: 12,
  head: 30,
  nearUpperArm: -6,
  nearForearm: 34,
  farUpperArm: 20,
  farForearm: 60,
});
footDown = groundFoot(groundFoot(footDown, 'near', STOP_NEAR), 'far', READY_FAR);
/**
 * Bent over the ball, the hands on its upper sides: a hip hinge with the hips
 * back and the knees bent, the pelvis as low as the arms need (`bendTo`), the
 * far heel up. The ball is out in front of the near toe, so the knee never
 * comes over it.
 */
function pickUp(x: number, torso: number, head: number, ball: Point, grip: number): Pose {
  const hand: Point = [ball[0], ball[1] + grip];
  let pose = body(x, bendTo(x, torso, hand, 0.56), { torso, head });
  pose = groundFoot(pose, 'near', STOP_NEAR);
  pose = toeDown(pose, 'far', READY_FAR + 0.17, 48);
  pose = armTo(pose, 'near', [hand[0] - 0.01, hand[1]]);
  return armTo(pose, 'far', [hand[0] + 0.01, hand[1] + 0.01]);
}
const bend = pickUp(STOP_NEAR - 0.15, 82, 62, [TRAP[0], R], 0.06);
// Up with it: the ball rises in front of the knee as the legs straighten, then comes in to the waist.
const LIFT: Point = [TRAP[0] + 0.02, 0.5];
const lifting = pickUp(STOP_NEAR - 0.14, 50, 36, LIFT, 0.0);
/** Standing at pelvis x with the feet at `near` and `far`, the ball held at the waist. */
const carrying = (x: number, near: number, far: number): Pose => {
  let pose = body(x, 0.875, { torso: 5, head: 16 });
  pose = groundFoot(pose, 'near', near);
  pose = groundFoot(pose, 'far', far);
  return hands(pose, [x + 0.38, 0.96]);
};
const NEAR_A = 0.5;
const FAR_A = 0.16;
const risen = carrying(STOP_NEAR - 0.18, STOP_NEAR, READY_FAR);
const back1 = carrying((NEAR_A + READY_FAR) / 2 - 0.02, NEAR_A, READY_FAR);
const back2 = carrying((NEAR_A + FAR_A) / 2 - 0.02, NEAR_A, FAR_A);
const back3 = carrying((NEAR0 + FAR_A) / 2 - 0.02, NEAR0, FAR_A);
const T_STILL = T_TRAP + 0.16;
const T_OFF = T_STILL + 0.14;
const T_DOWN = T_OFF + 0.18;
const T_GRAB = T_DOWN + 0.36;
const T_LIFT = T_GRAB + 0.08 + 0.24;
const T_RISEN = T_LIFT + 0.24;
const T_S1 = T_RISEN + 0.36;
const T_S2 = T_S1 + 0.34;
const T_S3 = T_S2 + 0.34;
const T_HOME = T_S3 + 0.34;

const p = d.player();
p.at(0, start)
  .hold(0.22)
  .move(T_DROP, set, { keys: 1 })
  .move(T_DROP + 0.1, letGo, { keys: 1, ease: 'out' })
  .move(T_LAND, farLands, { keys: 3, lift: 0.05 })
  .move(T_LOADED, plant, { keys: 3, lift: 0.06 })
  .move(T_K, strike, { keys: 2, ease: 'in' })
  .move(T_K + 0.2, follow, { keys: 2, ease: 'out', clear: 0.06 })
  .move(T_K + 0.44, landing, { keys: 3, lift: 0.06 })
  .move(T_K + 0.58, landed, { keys: 1 })
  .move(T_K + 0.74, farDown, { keys: 2, lift: 0.04 })
  .move(T_K + 0.92, ready, { keys: 1 })
  .hold(T_TRAP - 0.42)
  .move(T_TRAP - 0.16, reach, { keys: 2, lift: 0.05 })
  .move(T_TRAP, trap, { keys: 1, ease: 'out' })
  .hold(T_STILL)
  .move(T_OFF, off, { keys: 1 })
  .move(T_DOWN, footDown, { keys: 2, lift: 0.04 })
  .move(T_GRAB, bend, { keys: 6 })
  .hold(T_GRAB + 0.08)
  .move(T_LIFT, lifting, { keys: 4 })
  .move(T_RISEN, risen, { keys: 4 })
  .move(T_S1, back1, { keys: 3, lift: 0.06 })
  .move(T_S2, back2, { keys: 3, lift: 0.06 })
  .move(T_S3, back3, { keys: 3, lift: 0.06 })
  .move(T_HOME, start, { keys: 3, lift: 0.05 })
  .loop();

const b = d.ball('football');
b.at(0, HOLD)
  .hold(T_DROP)
  .bounce(T_BOUNCE, HOLD[0])
  .fly(T_K, C)
  .fly(T_WALL, [WALL - R, WALL_Y])
  .bounce(T_WALL + fall1, B1)
  .bounce(T_WALL + fall1 + hop1, B2)
  .bounce(T_B3, B3)
  .roll(T_TRAP, TRAP[0], { slowTo: ARRIVE / vRoll })
  .hold(T_GRAB + 0.08)
  .at(T_LIFT, LIFT, 'inOut')
  .at(T_RISEN, [risen.x + 0.38, 0.96], 'inOut')
  .at(T_S1, [back1.x + 0.38, 0.96], 'inOut')
  .at(T_S2, [back2.x + 0.38, 0.96], 'inOut')
  .at(T_S3, [back3.x + 0.38, 0.96], 'inOut')
  .at(T_HOME, HOLD, 'inOut')
  .loop();

// Step 1 the hold, step 2 the drop and the plant, step 3 the strike and the
// landing, step 4 the rebound stopped; back to the mark with the ball (step 1).
d.cue(0, 0)
  .cue(T_DROP, 1)
  .cue(T_K - 0.04, 2)
  .cue(T_TRAP - 0.45, 3)
  .cue(T_RISEN, 0);
// The still: the laces on the ball just off the grass, knee and head over it.
d.poster(T_K);

export default d.build();
