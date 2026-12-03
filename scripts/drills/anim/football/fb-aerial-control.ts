/**
 * fb-aerial-control: a throw straight up, the ball cushioned on the thigh.
 *
 * The player faces right holding the ball at chest height, dips, and tosses
 * it straight up with both hands, legs and arms together, letting go over the
 * face. While it is up the arms come down and the weight goes onto the far
 * leg; the near thigh rises early to about level and waits under the ball.
 * The thigh waits a touch above level and is already dropping when the ball
 * lands on its middle (the give): the ball loses nearly all its speed and
 * rides the falling thigh for a moment, rolls forward along it as it tilts
 * toward the knee, drops off in front of the knee, bounces twice, low, and
 * stops a short step in front. The foot comes down a step toward it; the
 * player bends (a hip hinge, knees bent and behind the ball, the far heel
 * up), lifts it up in front of the knees and stands with it at the chest
 * again, the front foot stepping back to its mark.
 *
 * Physics, in slow motion 1.25× (flights fall with g / 1.25²; the speeds
 * below are real): released at 1.68 m, the top at 2.4 m (0.7 m over the
 * head), onto the thigh at about 1.0 m at 5.2 m/s; the thigh, dropping at
 * about 0.9 m/s, takes the ball down with it and it leaves the knee end at
 * about 1.5 m/s, mostly downward; the grass keeps half the vertical and half
 * the horizontal speed at the first bounce, 45 % at the second, then a short
 * roll to rest 0.75 m in front of the pelvis. The toss releases the ball at
 * the speed its flight needs; the arms are lowered to the sides (the far one
 * a little back) before the ball comes past the chest, so nothing crosses
 * its line.
 *
 * The view is 5.9 m. Deviations from the brief: the throw tops out at 2.4 m,
 * not about 3 m ("above head height" in the text), so the view is 5.9 m, not
 * 7.5 m, and the figure stays large on the card; the moments shift with the
 * physics (release 0.77 s, contact 1.91 s, not 0.4 s and 1.6 s); the ball
 * bounces twice before it settles, and the player takes a short step to it.
 *
 * Cues: step 2 for the throw, step 1 (the thigh's technique) from the rise
 * of the thigh, step 2 again as the ball is picked up for the next throw.
 * The poster is the ball landing on the raised thigh.
 */
import { BALL_RADIUS, RIG, STROKE, type Point } from '../../../../src/lib/drills/motion';
import { armTo, groundFoot, toeDown } from '../../ik';
import { drill, type Pose } from '../../kit';

const D = 5;
const SLOW = 1.25;
const R = BALL_RADIUS.football;
/** The top of the throw (the ball's centre), about 0.7 m over the head. */
const PEAK = 2.4;

const d = drill({ duration: D, view: [-2.45, 3.45], surface: 'grass', slow: SLOW });
const g = d.gravity;

function body(x: number, y: number, angles: Partial<Pose>): Pose {
  return {
    x,
    y,
    facing: 1,
    torso: 4,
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

/** Where the feet stand: ankles. */
const NEAR = 0.07;
const FAR = -0.03;
const feet = (p: Pose) => groundFoot(groundFoot(p, 'near', NEAR), 'far', FAR);
const toes = (p: Pose, foot: number) =>
  toeDown(toeDown(p, 'near', NEAR + 0.17, foot), 'far', FAR + 0.17, foot);

/** Both hands on the ball's sides, `under` below its middle. */
function hands(p: Pose, ball: Point, under = 0.05): Pose {
  p = armTo(p, 'near', [ball[0] - 0.02, ball[1] - under]);
  return armTo(p, 'far', [ball[0] + 0.02, ball[1] - under + 0.01]);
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

// ── The throw: a dip, then legs and arms together, the ball let go over the face ──
const CHEST: Point = [0.34, 1.2];
const start = hands(feet(body(0, 0.885, { torso: 3, head: 8 })), CHEST);
const DIP: Point = [0.31, 0.98];
const dip = hands(feet(body(0, 0.835, { torso: 10, head: 2 })), DIP, 0.07);
const REL: Point = [0.3, 1.68];
/** Release speed (loop time) for the top at PEAK; the toss takes the ball from rest at DIP. */
const V_REL = Math.sqrt(2 * g * (PEAK - REL[1]));
const T_DIP = 0.3;
const T_REL = T_DIP + (2 * Math.hypot(REL[0] - DIP[0], REL[1] - DIP[1])) / V_REL;
const release = hands(toes(body(0, 0.925, { torso: 0, head: -16 }), 74), REL, 0.09);
// The arms run on up and stop; the ball leaves them.
let reach = toes(body(0, 0.915, { torso: -2, head: -28 }), 76);
reach = armTo(armTo(reach, 'near', [0.23, 1.79]), 'far', [0.26, 1.79]);
// Watching it, the arms coming down in an arc in front, then to the sides
// before the ball comes down past the chest; the weight goes onto the far foot.
let arc = feet(body(0, 0.89, { torso: -3, head: -34 }));
arc = armTo(armTo(arc, 'near', [0.44, 1.36]), 'far', [0.47, 1.37]);
const watch = toeDown(
  feet(
    body(0, 0.88, {
      torso: -2,
      head: -30,
      nearUpperArm: -14,
      nearForearm: 14,
      farUpperArm: 12,
      farForearm: 30,
    }),
  ),
  'near',
  NEAR + 0.17,
  76,
);
const T_PEAK = T_REL + V_REL / g;

// ── The control: standing leg bent, the near thigh up under the ball ──
// The arms stay low at the sides, the far one a little back: anything in
// front would cross the line the ball comes down and drops off the thigh.
function onThigh(
  thigh: number,
  shin: number,
  foot: number,
  y: number,
  torso: number,
  head: number,
): Pose {
  const p = body(0, y, {
    torso,
    head,
    nearUpperArm: -22,
    nearForearm: 4,
    farUpperArm: -10,
    farForearm: 6,
    nearThigh: thigh,
    nearShin: shin,
    nearFoot: foot,
  });
  return groundFoot(p, 'far', FAR);
}
/** The ball's centre resting on top of the near thigh, `along` of the way from the hip to the knee. */
function onThighAt(pose: Pose, along: number): Point {
  const t = (pose.nearThigh * Math.PI) / 180;
  const out = STROKE.thigh / 2 + R;
  return [
    pose.x + pose.facing * (along * RIG.thigh * Math.sin(t) + out * Math.cos(t)),
    pose.y - along * RIG.thigh * Math.cos(t) + out * Math.sin(t),
  ];
}
// The thigh rises early to a touch above level and waits; as the ball comes
// down it is already dropping, so it lands on the middle of a thigh that gives.
const meet = onThigh(88, -4, 64, 0.868, -3, 20);
const contact = onThigh(82, -6, 64, 0.866, -3, 26);
const C = onThighAt(contact, 0.6);
const T_C = T_PEAK + Math.sqrt((2 * (PEAK - C[1])) / g);
const prep = onThigh(48, -18, 66, 0.876, -1, 6);
// The give: the thigh keeps dropping with the ball on it, the ball losing its
// speed; it tilts toward the knee and the ball rolls forward along it and
// drops off in front of the knee.
const RIDE = [
  { dt: 0.055, pose: onThigh(74, -9, 63, 0.866, -2, 30), along: 0.64 },
  { dt: 0.11, pose: onThigh(66, -12, 63, 0.866, -1, 32), along: 0.7 },
  { dt: 0.165, pose: onThigh(58, -15, 64, 0.866, 0, 34), along: 0.78 },
].map((r) => ({ ...r, ball: onThighAt(r.pose, r.along) }));
const lowered = onThigh(30, -20, 76, 0.875, 4, 40);
const T_LOWERED = T_C + 0.42;

// ── The ball after the cushion: off the front of the knee, a soft drop in front of the feet ──
const OFF = RIDE[2]!.ball;
/** Leaving the thigh at the speed it rolled off it, in loop time. */
const V_OFF: Point = [
  (OFF[0] - RIDE[1]!.ball[0]) / (RIDE[2]!.dt - RIDE[1]!.dt),
  (OFF[1] - RIDE[1]!.ball[1]) / (RIDE[2]!.dt - RIDE[1]!.dt),
];
const FALL = (V_OFF[1] + Math.sqrt(V_OFF[1] * V_OFF[1] + 2 * g * (OFF[1] - R))) / g;
const LAND1 = OFF[0] + V_OFF[0] * FALL;
const T_LAND1 = T_C + RIDE[2]!.dt + FALL;
const V_LAND = g * FALL - V_OFF[1];
/** The grass keeps half the vertical speed and half the horizontal at the first bounce. */
const HOP1 = (2 * 0.5 * V_LAND) / g;
const LAND2 = LAND1 + 0.5 * V_OFF[0] * HOP1;
const HOP2 = HOP1 * 0.45;
const LAND3 = LAND2 + 0.35 * V_OFF[0] * HOP2;
const REST = LAND3 + 0.02;
const T_REST = T_LAND1 + HOP1 + HOP2 + 0.16;

// The foot comes down a short step ahead, toward the ball: then the ball is
// in reach of the bend with the knees behind it.
const NEAR_STEP = REST - 0.47;
let footDown = body((NEAR_STEP + FAR) / 2 + 0.03, 0.87, {
  torso: 8,
  head: 36,
  nearUpperArm: -6,
  nearForearm: 30,
  farUpperArm: 12,
  farForearm: 44,
});
footDown = groundFoot(groundFoot(footDown, 'near', NEAR_STEP), 'far', FAR);
const T_DOWN = T_LOWERED + 0.3;

// ── The pick-up: a hip hinge, both hands on the ball, up with it to the chest ──
const BALL_REST: Point = [REST, R];
/**
 * Bent over the ball, the hands on its upper sides: a hip hinge with the hips
 * back and the knees bent, the pelvis as low as the arms need (`bendTo`), the
 * far heel up; the ball out in front of the near toe, so the knee never comes
 * over it.
 */
function pickUp(x: number, torso: number, head: number, ball: Point, grip: number): Pose {
  const hand: Point = [ball[0], ball[1] + grip];
  let pose = body(x, bendTo(x, torso, hand, 0.56), { torso, head });
  pose = groundFoot(pose, 'near', NEAR_STEP);
  pose = toeDown(pose, 'far', FAR + 0.17, 46);
  pose = armTo(pose, 'near', [hand[0] - 0.01, hand[1]]);
  return armTo(pose, 'far', [hand[0] + 0.01, hand[1] + 0.01]);
}
const squat = pickUp(NEAR_STEP - 0.1, 78, 60, BALL_REST, 0.06);
const LIFT: Point = [REST + 0.02, 0.5];
const rising = pickUp(NEAR_STEP - 0.12, 48, 34, LIFT, 0.0);
const CARRY: Point = [0.42, 0.9];
const lifting = hands(
  groundFoot(groundFoot(body(0.04, 0.86, { torso: 16, head: 14 }), 'near', NEAR_STEP), 'far', FAR),
  CARRY,
);

const T_BEND = Math.max(T_DOWN + 0.12, 2.86);
const T_GRAB = Math.max(T_REST + 0.04, T_BEND + 0.45);
const T_RISE = T_GRAB + 0.1 + 0.26;
const T_UP = T_RISE + 0.26;
const T_CHEST = 4.55;

const p = d.player();
p.at(0, start)
  .move(T_DIP, dip, { keys: 2 })
  .move(T_REL, release, { keys: 3, ease: 'in' })
  .move(T_REL + 0.15, reach, { keys: 1, ease: 'out' })
  .move(T_REL + 0.42, arc, { keys: 2 })
  .move(T_C - 0.36, watch, { keys: 2 })
  .move(T_C - 0.24, prep, { keys: 2, lift: 0.04, ease: 'in' })
  .move(T_C - 0.08, meet, { keys: 2, ease: 'out' })
  .move(T_C, contact, { keys: 0, ease: 'in' });
for (const r of RIDE) p.move(T_C + r.dt, r.pose, { keys: 0, ease: 'linear' });
p.move(T_LOWERED, lowered, { keys: 2, ease: 'out' })
  .move(T_DOWN, footDown, { keys: 3, lift: 0.03 })
  .hold(T_BEND)
  .move(T_GRAB, squat, { keys: 8 })
  .hold(T_GRAB + 0.1)
  .move(T_RISE, rising, { keys: 4 })
  .move(T_UP, lifting, { keys: 4 })
  .move(T_CHEST, start, { keys: 3, lift: 0.04 })
  .loop();

const b = d.ball('football');
b.at(0, CHEST).at(T_DIP, DIP, 'inOut').at(T_REL, REL, 'in').fly(T_PEAK, [REL[0], PEAK]).fly(T_C, C);
for (const r of RIDE) b.at(T_C + r.dt, r.ball);
b.bounce(T_LAND1, LAND1)
  .bounce(T_LAND1 + HOP1, LAND2)
  .bounce(T_LAND1 + HOP1 + HOP2, LAND3)
  .roll(T_REST, BALL_REST[0], { slowTo: 0 })
  .hold(T_GRAB + 0.1)
  .at(T_RISE, LIFT, 'inOut')
  .at(T_UP, CARRY, 'inOut')
  .at(T_CHEST, CHEST, 'inOut')
  .loop();

// Step 2 the throw above the head; step 1 the thigh's technique; step 2 again
// as the ball is picked up for the next throw.
d.cue(0, 1)
  .cue(T_C - 0.5, 0)
  .cue(T_BEND, 1);
// The still: the ball landing on the raised thigh.
d.poster(T_C);

export default d.build();
