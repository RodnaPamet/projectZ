/**
 * Two-bone inverse kinematics for the drill rig, and where a ball touches it.
 *
 * Poses are written as angles (docs/drills.md), but a believable pose is
 * mostly about where the feet and hands ARE: a planted foot on the ground, a
 * hand on the ball, a racket head at the contact point. These helpers solve
 * the angles from those points, so the feet stay on the ground and a ball can
 * sit exactly at a contact.
 *
 * Every function returns a NEW pose and leaves its argument alone. Points are
 * world metres; a figure must face 1 or −1 (IK is not defined mid-turn).
 *
 * The toolkit's `Pose` is the format's pose plus the hand that holds the
 * racket (`racketHand`, near when absent) and the racket's layer
 * (`racketFront`): the racket helpers work for either hand by reading the
 * pose's, and the kit moves both where the format keeps them (the figure, the
 * key).
 *
 * Bends: a knee always bends FORWARD (the shin swings back from the thigh),
 * an elbow always bends the natural way (the forearm swings forward from the
 * upper arm). Each solved angle is written as the turn closest to the angle
 * the pose already had, so a key that follows another interpolates the short
 * way; pass a pose that is already close.
 */
import {
  BALL_RADIUS,
  RACKET,
  RIG,
  STROKE,
  defaultRacketFront,
  down,
  forwardKinematics,
  type BallKind,
  type Joints,
  type Point,
  type Pose as FormatPose,
  type RacketHand,
} from '../../src/lib/drills/motion';

export type Side = 'near' | 'far';

/**
 * A pose as the toolkit builds and passes it: the format's pose (a key
 * without its time), plus two things the format keeps elsewhere, which the
 * kit puts there:
 *
 *  - `racketHand`: the hand that holds the racket, near when absent (the
 *    format's figure field). The racket helpers read it, so they work for
 *    either hand; the kit refuses a pose whose hand is not its figure's.
 *  - `racketFront`: the racket on top (true) or behind the torso (false) for
 *    the segment that starts at a key made from this pose (the format's key
 *    field); the hand's default when absent: front for near, behind for far.
 */
export interface Pose extends FormatPose {
  racketHand?: RacketHand;
  racketFront?: boolean;
}

/** The arm that holds the racket: the pose's `racketHand`, near when absent. */
export function racketArm(pose: Pose): Side {
  return pose.racketHand === 'far' ? 'far' : 'near';
}

/** The other arm: the free hand (the toss, the throat, pointing at the ball). */
export function freeArm(pose: Pose): Side {
  return racketArm(pose) === 'near' ? 'far' : 'near';
}

/** Every joint of a pose, the racket's from the hand that holds it. */
export function jointsOf(pose: Pose): Joints {
  return forwardKinematics(pose, racketArm(pose));
}

/** The pose's racket layer: its `racketFront`, or its hand's default. */
export function racketFrontOf(pose: Pose): boolean {
  return typeof pose.racketFront === 'boolean'
    ? pose.racketFront
    : defaultRacketFront(racketArm(pose));
}

const DEG = 180 / Math.PI;
const RAD = Math.PI / 180;

const fmt = (p: Point) => `(${p[0].toFixed(3)}, ${p[1].toFixed(3)})`;

/** `angle` plus whole turns, as close as possible to `reference`. */
export function wrapNear(angle: number, reference: number): number {
  return angle + 360 * Math.round((reference - angle) / 360);
}

function facingOf(pose: Pose, what: string): 1 | -1 {
  if (pose.facing !== 1 && pose.facing !== -1) {
    throw new Error(`${what}: the pose faces ${pose.facing}; IK needs 1 or -1`);
  }
  return pose.facing;
}

/** A world point in the figure's own frame (forward = +x), relative to its pelvis. */
function local(pose: Pose, p: Point, what: string): Point {
  const facing = facingOf(pose, what);
  if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) {
    throw new Error(`${what}: the target is not a point`);
  }
  return [(p[0] - pose.x) * facing, p[1] - pose.y];
}

/** A local direction in the world. */
function worldDir(pose: Pose, d: Point): Point {
  return [pose.facing * d[0], d[1]];
}

/** The down-angle (0 straight down, 90 forward) of a local direction. */
const downAngle = (d: Point) => Math.atan2(d[0], -d[1]) * DEG;

/**
 * Two bones from `root` to `target` (both local), lengths a and b. `bend` +1
 * puts the middle joint forward of the root–target line (a knee), −1 behind
 * it (an elbow). Returns down-angles.
 */
function twoBone(root: Point, target: Point, a: number, b: number, bend: 1 | -1, what: string) {
  const dx = target[0] - root[0];
  const dy = target[1] - root[1];
  const reach = Math.hypot(dx, dy);
  if (reach > a + b + 1e-6) {
    throw new Error(
      `${what}: the target is ${reach.toFixed(3)} m away and the limb reaches ${(a + b).toFixed(2)} m`,
    );
  }
  if (reach < Math.abs(a - b) + 0.02) {
    throw new Error(
      `${what}: the target is ${reach.toFixed(3)} m away, too close to fold the limb that far`,
    );
  }
  const phi = downAngle([dx, dy]);
  const cosAlpha = (a * a + reach * reach - b * b) / (2 * a * reach);
  const alpha = Math.acos(Math.min(1, Math.max(-1, cosAlpha))) * DEG;
  const first = phi + bend * alpha;
  const middle: Point = [root[0] + a * Math.sin(first * RAD), root[1] - a * Math.cos(first * RAD)];
  const second = downAngle([target[0] - middle[0], target[1] - middle[1]]);
  return { first, second };
}

const THIGH = { near: 'nearThigh', far: 'farThigh' } as const;
const SHIN = { near: 'nearShin', far: 'farShin' } as const;
const FOOT = { near: 'nearFoot', far: 'farFoot' } as const;
const UPPER = { near: 'nearUpperArm', far: 'farUpperArm' } as const;
const FORE = { near: 'nearForearm', far: 'farForearm' } as const;

/** One leg so its ANKLE lands on the world point; the knee bends forward. */
export function legTo(pose: Pose, side: Side, ankle: Point): Pose {
  const what = `legTo ${side} ankle ${fmt(ankle)}`;
  const target = local(pose, ankle, what);
  const { first, second } = twoBone([0, 0], target, RIG.thigh, RIG.shin, 1, what);
  const thigh = wrapNear(first, pose[THIGH[side]]);
  // A knee only bends one way: the shin is 0–180° behind the thigh.
  const shin = wrapNear(second, thigh - 90);
  return { ...pose, [THIGH[side]]: thigh, [SHIN[side]]: shin };
}

/** Both legs so each ANKLE lands on its world point; either may be left out. */
export function legsTo(pose: Pose, ankles: { near?: Point; far?: Point }): Pose {
  let p = pose;
  if (ankles.near) p = legTo(p, 'near', ankles.near);
  if (ankles.far) p = legTo(p, 'far', ankles.far);
  return p;
}

/** A foot's direction in the world for a foot angle. */
const footDir = (pose: Pose, foot: number): Point => worldDir(pose, down(foot));

/**
 * Plants a FLAT foot (foot 90, sole on the ground: ankle at y = 0.04) with its
 * ankle at world x. `foot` tilts it (a few degrees either way still reads as
 * flat; the lower end must stay on the ground, so prefer toeDown/heelDown).
 */
export function groundFoot(
  pose: Pose,
  side: Side,
  x: number,
  options: { foot?: number } = {},
): Pose {
  const foot = options.foot ?? 90;
  return legTo({ ...pose, [FOOT[side]]: foot }, side, [x, RIG.sole]);
}

/**
 * The toe on the ground at world x, the heel raised: the foot at `foot`
 * degrees (below 90; 50–70 is a push-off, 30 is high on the toes).
 */
export function toeDown(pose: Pose, side: Side, toeX: number, foot: number): Pose {
  const d = footDir(pose, foot);
  const ankle: Point = [toeX - RIG.toe * d[0], RIG.sole - RIG.toe * d[1]];
  return legTo({ ...pose, [FOOT[side]]: foot }, side, ankle);
}

/**
 * The heel on the ground at world x, the toes raised: the foot at `foot`
 * degrees (above 90; 105–120 is a heel strike or a locked "toes up" ankle).
 */
export function heelDown(pose: Pose, side: Side, heelX: number, foot: number): Pose {
  const d = footDir(pose, foot);
  const ankle: Point = [heelX + RIG.heel * d[0], RIG.sole + RIG.heel * d[1]];
  return legTo({ ...pose, [FOOT[side]]: foot }, side, ankle);
}

/** The world point of one of a pose's joints. */
export function jointOf(pose: Pose, joint: keyof Omit<Joints, 'racket'>): Point {
  return forwardKinematics(pose)[joint];
}

/**
 * One arm so its HAND centre (wrist + 0.03 along the forearm) lands on the
 * world point; the elbow bends the natural way.
 */
export function armTo(pose: Pose, side: Side, hand: Point): Pose {
  const what = `armTo ${side} hand ${fmt(hand)}`;
  const shoulder = local(pose, forwardKinematics(pose).shoulder, what);
  const target = local(pose, hand, what);
  const { first, second } = twoBone(
    shoulder,
    target,
    RIG.upperArm,
    RIG.forearm + RIG.hand,
    -1,
    what,
  );
  const upper = wrapNear(first, pose[UPPER[side]]);
  // An elbow only bends one way: the forearm is 0–180° ahead of the upper arm.
  const fore = wrapNear(second, upper + 90);
  return { ...pose, [UPPER[side]]: upper, [FORE[side]]: fore };
}

/**
 * The racket arm (the pose's `racketHand`) so the racket's HEAD CENTRE lands
 * on the world point, the racket at `racket` degrees: the hand goes 0.46 back
 * along the racket.
 */
export function racketTo(pose: Pose, head: Point, racket: number): Pose {
  const d = worldDir(pose, down(racket));
  const hand: Point = [head[0] - RACKET.head * d[0], head[1] - RACKET.head * d[1]];
  return armTo({ ...pose, racket }, racketArm(pose), hand);
}

// ─── Contacts ───────────────────────────────────────────────────────────

/** Where a football can touch a figure. */
export type Surface = 'laces' | 'inside' | 'sole' | 'toe' | 'thigh';

/** Half a foot's drawn thickness: the sole and the laces are this far from its centre line. */
const FOOT_HALF = STROKE.foot / 2;

/**
 * The ball's CENTRE when it touches `surface` of the `side` leg, for a ball
 * of `kind`: put a ball key here at the instant of contact. The side view
 * draws the foot as a segment; the surfaces are:
 *
 *  - laces: on top of the forefoot, 0.12 along the foot, the ball out along
 *    the foot's upper normal. With a pointed foot (20–40) the ball is in
 *    front of the instep, as in a driven kick.
 *  - inside: the foot is turned out, which a side view cannot draw, so the
 *    arch is just in front of the ankle: the ball is 0.05 + r in front of
 *    the ankle and 0.02 above it (the arch meets the ball's middle with the
 *    sole just off the grass). Its toes then pass behind the ball.
 *  - sole: under the middle of the foot (a sole tap or a drag-back).
 *  - toe: off the toe, along the foot.
 *  - thigh: on top of the thigh, 60 % of the way to the knee.
 */
export function ballAt(
  pose: Pose,
  side: Side,
  surface: Surface,
  kind: BallKind = 'football',
): Point {
  const r = BALL_RADIUS[kind];
  const j = forwardKinematics(pose);
  const foot = pose[FOOT[side]] * RAD;
  // Along the foot, and its upper (laces) normal, in the world.
  const d = worldDir(pose, [Math.sin(foot), -Math.cos(foot)]);
  const top = worldDir(pose, [Math.cos(foot), Math.sin(foot)]);
  const ankle = side === 'near' ? j.nearAnkle : j.farAnkle;
  const toe = side === 'near' ? j.nearToe : j.farToe;
  const at = (p: Point, along: number, dir: Point, out: number, normal: Point): Point => [
    p[0] + along * dir[0] + out * normal[0],
    p[1] + along * dir[1] + out * normal[1],
  ];
  switch (surface) {
    case 'laces':
      return at(ankle, 0.12, d, FOOT_HALF + r, top);
    case 'sole':
      return at(ankle, 0.06, d, -(FOOT_HALF + r), top);
    case 'toe':
      return at(toe, FOOT_HALF + r, d, 0, top);
    case 'inside':
      return [ankle[0] + pose.facing * (0.05 + r), ankle[1] + 0.02];
    case 'thigh': {
      const thigh = pose[THIGH[side]] * RAD;
      const along = worldDir(pose, [Math.sin(thigh), -Math.cos(thigh)]);
      const upper = worldDir(pose, [Math.cos(thigh), Math.sin(thigh)]);
      return at(j.pelvis, 0.6 * RIG.thigh, along, STROKE.thigh / 2 + r, upper);
    }
  }
}

/**
 * The inverse of `ballAt`: moves the `side` leg so `surface` touches a ball
 * centred at `ball`, keeping the foot angle the pose already has. Throws when
 * the leg cannot reach.
 */
export function footToBall(
  pose: Pose,
  side: Side,
  surface: Exclude<Surface, 'thigh'>,
  ball: Point,
  kind: BallKind = 'football',
): Pose {
  // ballAt is the ankle plus an offset that depends only on the foot angle
  // and the facing, so solve once with the current leg and shift the ankle.
  const j = forwardKinematics(pose);
  const ankle = side === 'near' ? j.nearAnkle : j.farAnkle;
  const now = ballAt(pose, side, surface, kind);
  return legTo(pose, side, [ankle[0] + ball[0] - now[0], ankle[1] + ball[1] - now[1]]);
}

/**
 * The racket head's centre, where a tennis ball sits at contact, for the
 * racket in the pose's hand.
 */
export function sweetSpot(pose: Pose): Point {
  const r = jointsOf(pose).racket;
  if (!r) throw new Error('sweetSpot: the pose has no racket angle');
  return r.head;
}

const SWAPPED = [
  ['nearUpperArm', 'farUpperArm'],
  ['nearForearm', 'farForearm'],
  ['nearThigh', 'farThigh'],
  ['nearShin', 'farShin'],
  ['nearFoot', 'farFoot'],
] as const;

/**
 * The same body with its other side toward the camera: near and far swap on
 * every limb, and a racket changes hand and flips its layer (a racket on the
 * camera's side of the body is on the far side once the labels swap). The
 * joints do not move; only which limb is drawn in front does. A near-hand
 * stroke built facing LEFT, swapped, is the right-handed partner's stroke:
 * that is how the pose library's `racketHand: 'far'` works. A right-footed
 * kick built facing left and swapped is a right-footed player facing left.
 */
export function swapSides(pose: Pose): Pose {
  const out: Pose = { ...pose };
  for (const [near, far] of SWAPPED) {
    out[near] = pose[far];
    out[far] = pose[near];
  }
  if (pose.racket === undefined) return out;
  // Without a racket (a kick seen from the other side) there is nothing to move.
  const hand = racketArm(pose) === 'near' ? 'far' : 'near';
  const front = !racketFrontOf(pose);
  out.racketHand = hand;
  if (front === defaultRacketFront(hand)) delete out.racketFront;
  else out.racketFront = front;
  return out;
}

// ─── Joint limits ───────────────────────────────────────────────────────

/**
 * What a body cannot do in a pose, as sentences; empty when it can. The side
 * view keeps the legs honest (they swing in the plane of the picture), so the
 * hips, knees and ankles are checked; the arms move in three dimensions and
 * project into anything (a serve's trophy position looks like a bent-back
 * elbow from the side), so they are left to the eye.
 *
 *   hip    thigh + torso      −45 … 140  (0 standing; a forward thigh or a
 *                                         forward lean both close the hip)
 *   knee   thigh − shin        −3 … 160  (the shin swings back only)
 *   ankle  foot − shin         20 … 130  (90 neutral; pointed below, toes up above;
 *                                         a flat foot under a bent knee reaches 120–130)
 *   neck   head − torso       −60 … 50
 */
export const JOINT_LIMITS = {
  hip: [-45, 140],
  knee: [-3, 160],
  ankle: [20, 130],
  neck: [-60, 50],
} as const;

/** One joint's angle in a pose and the range it must stay in. */
export interface JointReading {
  /** `near knee`, `far ankle`, `neck`, `near elbow`… */
  joint: string;
  value: number;
  lo: number;
  hi: number;
}

const outside = (r: JointReading) => r.value < r.lo - 1e-6 || r.value > r.hi + 1e-6;

/** The hips, knees, ankles and neck of a pose, against JOINT_LIMITS. */
export function jointReadings(pose: Pose): JointReading[] {
  const reading = (joint: keyof typeof JOINT_LIMITS, side: string, value: number) => {
    const [lo, hi] = JOINT_LIMITS[joint];
    return { joint: `${side}${joint}`, value, lo, hi };
  };
  const readings: JointReading[] = [];
  for (const side of ['near', 'far'] as const) {
    const thigh = pose[THIGH[side]];
    const shin = pose[SHIN[side]];
    readings.push(
      reading('hip', `${side} `, thigh + pose.torso),
      reading('knee', `${side} `, thigh - shin),
      reading('ankle', `${side} `, pose[FOOT[side]] - shin),
    );
  }
  readings.push(reading('neck', '', pose.head - pose.torso));
  return readings;
}

export function jointProblems(pose: Pose): string[] {
  return jointReadings(pose)
    .filter(outside)
    .map((r) => `${r.joint} is ${r.value.toFixed(0)}°, outside ${r.lo}…${r.hi}`);
}

/**
 * What the picture shows an ARM doing that a body would not, for the eye to
 * judge (the sheet prints these with a `?`, not a `!`): an elbow bent
 * BACKWARDS, or folded tighter than an arm folds. Arms move in three
 * dimensions, so neither is an error by itself: a serve's trophy position or
 * an overhead's racket arm, the elbow out to the side, projects into an
 * elbow bent back 80–90°. A forehand, a run or a throw-in never does: there
 * it is a typing slip in an angle.
 *
 *   elbow  forearm − upper arm, folded into −180 … 180 (0 straight, 90 a right
 *          angle); a note below −15 (bent back) or above 155 (folded flat)
 */
export const ELBOW_NOTE = [-15, 155] as const;

/** Both elbows' bend as the picture shows it, folded into −180 … 180, against ELBOW_NOTE. */
export function armReadings(pose: Pose): JointReading[] {
  return (['near', 'far'] as const).map((side) => {
    const raw = pose[FORE[side]] - pose[UPPER[side]];
    const value = raw - 360 * Math.round(raw / 360);
    return { joint: `${side} elbow`, value, lo: ELBOW_NOTE[0], hi: ELBOW_NOTE[1] };
  });
}

/** The arm readings worth a look, as sentences. */
export function armNotes(pose: Pose): string[] {
  return armReadings(pose)
    .filter(outside)
    .map((r) =>
      r.value < r.lo
        ? `${r.joint} bends back ${(-r.value).toFixed(0)}° in the picture: right only for an arm out of the picture's plane (a serve's trophy)`
        : `${r.joint} folds ${r.value.toFixed(0)}°, flatter than an arm folds`,
    );
}

/** Whether a reading is outside its range (a problem for a leg, a note for an arm). */
export const isOutside = outside;

/** Sets a foot RELATIVE to its shin: 90 neutral, 40–60 pointed, 100–115 toes up. */
export function ankle(pose: Pose, side: Side, relative: number): Pose {
  return { ...pose, [FOOT[side]]: pose[SHIN[side]] + relative };
}
