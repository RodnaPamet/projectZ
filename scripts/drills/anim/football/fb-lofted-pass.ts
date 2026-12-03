/**
 * fb-lofted-pass: a long, high pass with the laces, toward a target 20 m away.
 *
 * A right-footed player stands at a mark two strides behind the ball, runs
 * up and plants the standing (far) foot beside the ball and a little behind
 * it, ahead of the hips, so the body leans back a little. The kicking (near)
 * leg swings from high behind and comes in low: the top of the foot, toes
 * down and the ankle locked, meets the ball below its middle (the inside of
 * the laces, near the toes: the side view cannot turn the foot out) and the
 * leg sweeps on up toward the target, long and high, the foot above the
 * hips. The ball climbs at 40° and leaves the frame at the top right; the
 * player steps down onto the kicking foot, looks up after it, then turns,
 * walks back to the mark (a new ball appears on the spot once the player has
 * passed it), turns again and sets up for the next one.
 *
 * Distances: the target 20 m away is off screen; the view is 7.5 m (the
 * brief's 9 m and narrower still, so the figure reads on the card): the run-up
 * is real (the mark 2.1 m behind the ball) and the ball is seen for its first
 * 5 m. Nothing on screen is compressed.
 *
 * The strike (check it with `sheet.ts fb-lofted-pass --speeds`): the kicking
 * ankle follows a drawn path, slow off the top of the back-swing (2.2 m/s),
 * accelerating evenly to 10 m/s at the ball, 7 m/s as the leg straightens
 * upward, and slowing to the top of the follow-through; the ankle stays
 * locked (the foot's angle is kept relative to the shin) and the toe clears
 * the grass all the way. The body brakes on the planted foot and rides
 * forward over it after the ball has gone.
 *
 * The ball: 16 m/s real at 40° (a 20 m pass, a little more than the drag-free
 * 14 m/s, for the air), slowed 1.3× like the whole loop, so it falls with
 * g / 1.69 and leaves the frame 0.5 s after the contact.
 *
 * Deviations from the brief: the contact is at 1.28 s, not 0.9 (a real
 * run-up from a standing start, slowed 1.3×); the walk back is five steps
 * with a pivot turn at each end (a turn is one segment: the facing passes
 * through 0). The run-up's slight angle cannot be drawn from the side.
 *
 * Cues: the set-up step while the player waits at the mark, the run-up and
 * plant step until the plant, the strike step through the follow-through and
 * the look up, and the repeat-and-count step on the walk back to the next
 * ball. The poster is just after the contact: the ball climbing, the leg
 * rising after it, the body leaning back.
 */
import {
  BALL_RADIUS,
  STROKE,
  forwardKinematics,
  type Point,
} from '../../../../src/lib/drills/motion';
import { ankle, groundFoot, heelDown, legTo, toeDown, type Side } from '../../ik';
import { drill, mix, type FigureTrack, type MoveOptions, type Pose } from '../../kit';

const D = 7;
const SLOW = 1.3;
const R = BALL_RADIUS.football;
const SPOT: Point = [0, R];
/** The standing foot's ankle: beside the ball and a little behind it, its toes behind the ball. */
const PLANT = -0.29;

const d = drill({ duration: D, view: [-2.75, 4.75], surface: 'grass', slow: SLOW });

const base = (x: number, y: number, a: Partial<Pose> = {}): Pose => ({
  x,
  y,
  facing: 1,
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
});
const other = (s: Side): Side => (s === 'near' ? 'far' : 'near');

/**
 * A step that sets a foot down: `move` to a moment `dt` before `t` with the
 * foot `h` above its spot (the other foot exactly where `pose` has it), then
 * straight down onto it, so the foot never grazes the grass on the way in.
 */
function landOn(
  track: FigureTrack,
  t: number,
  pose: Pose,
  side: Side,
  options: MoveOptions = {},
  dt = 0.035,
  h = 0.03,
): FigureTrack {
  const { t: t0, ease: _e, racketFront: _r, ...last } = track.keys[track.keys.length - 1]!;
  const j = forwardKinematics(pose);
  const anklePoint = (side: Side) => (side === 'near' ? j.nearAnkle : j.farAnkle);
  const foot = (side: Side) => (side === 'near' ? 'nearFoot' : 'farFoot');
  let pre = mix(last, pose, 1 - dt / (t - t0));
  const o = other(side);
  pre = legTo({ ...pre, [foot(o)]: pose[foot(o)] }, o, anklePoint(o));
  const a = anklePoint(side);
  pre = legTo({ ...pre, [foot(side)]: pose[foot(side)] }, side, [a[0], a[1] + h]);
  return track.move(t - dt, pre, options).move(t, pose, { keys: 0, ease: 'linear' });
}

/**
 * A foot leaving the ground: a key `dt` after the last with that foot lifted
 * `h` straight up (the body on its way to `pose`, the other foot where both
 * poses have it), so the toe never drags forward as it goes.
 */
function liftOff(track: FigureTrack, t: number, pose: Pose, side: Side, dt = 0.035, h = 0.03) {
  const { t: t0, ease: _e, racketFront: _r, ...last } = track.keys[track.keys.length - 1]!;
  const jl = forwardKinematics(last);
  const jn = forwardKinematics(pose);
  const foot = (side: Side) => (side === 'near' ? 'nearFoot' : 'farFoot');
  const o = other(side);
  let pre = mix(last, pose, dt / (t - t0));
  pre = legTo({ ...pre, [foot(o)]: pose[foot(o)] }, o, o === 'near' ? jn.nearAnkle : jn.farAnkle);
  const a = side === 'near' ? jl.nearAnkle : jl.farAnkle;
  pre = legTo({ ...pre, [foot(side)]: last[foot(side)] }, side, [a[0], a[1] + h]);
  return track.move(t0 + dt, pre, { keys: 0, ease: 'linear' });
}

// ── The run-up: a right-footed player, two strides and a long last one ──

// At the mark: the left (far) foot forward, the right on its toe behind,
// eyes on the ball.
let start = base(-2.13, 0.87, {
  torso: 8,
  head: 18,
  nearUpperArm: -6,
  nearForearm: 24,
  farUpperArm: 10,
  farForearm: 34,
});
start = groundFoot(start, 'far', -1.99);
start = toeDown(start, 'near', -2.25, 64);

// Leaning into the run, the back heel rising; the left arm starts forward.
let lean = base(-2.04, 0.85, {
  torso: 18,
  head: 16,
  nearUpperArm: -24,
  nearForearm: 20,
  farUpperArm: 26,
  farForearm: 80,
});
lean = groundFoot(lean, 'far', -1.99);
lean = toeDown(lean, 'near', -2.25, 46);

// The right foot swings through under the body, the left heel rising.
let swing = base(-1.83, 0.865, {
  torso: 17,
  head: 14,
  nearUpperArm: -10,
  nearForearm: 46,
  farUpperArm: 12,
  farForearm: 70,
});
swing = toeDown(swing, 'far', -1.82, 64);
swing = ankle(legTo(swing, 'near', [-1.79, 0.26]), 'near', 98);

// The right foot lands ahead; the left pushes off its toe. Left arm forward.
let land1 = base(-1.58, 0.84, {
  torso: 15,
  head: 14,
  nearUpperArm: -34,
  nearForearm: 20,
  farUpperArm: 34,
  farForearm: 100,
});
land1 = groundFoot(land1, 'near', -1.33);
land1 = toeDown(land1, 'far', -1.82, 46);

// Over the right foot, the left knee driving through.
let mid1 = base(-1.37, 0.825, {
  torso: 14,
  head: 14,
  nearUpperArm: -4,
  nearForearm: 60,
  farUpperArm: 4,
  farForearm: 64,
});
mid1 = groundFoot(mid1, 'near', -1.33);
mid1 = ankle(legTo(mid1, 'far', [-1.53, 0.27]), 'far', 86);

// The right foot pushes off for the last, long stride. Right arm forward.
let off1 = base(-1.11, 0.86, {
  torso: 12,
  head: 16,
  nearUpperArm: 30,
  nearForearm: 100,
  farUpperArm: -30,
  farForearm: 20,
});
off1 = toeDown(off1, 'near', -1.16, 44);
off1 = ankle(legTo(off1, 'far', [-0.89, 0.34]), 'far', 96);

// In the air: the kicking leg folds back; the standing leg reaches for its
// spot; the left arm swings up and out; the body starts to sit back.
let bound = base(-0.84, 0.88, {
  torso: 2,
  head: 18,
  nearUpperArm: 0,
  nearForearm: 50,
  farUpperArm: 34,
  farForearm: 70,
});
bound = ankle(legTo(bound, 'near', [-1.22, 0.55]), 'near', 32);
bound = ankle(legTo(bound, 'far', [-0.46, 0.16]), 'far', 100);

// The plant: the standing foot beside and a little behind the ball, ahead
// of the hips, so the body leans back a little; the kicking leg cocked.
let plant = base(-0.68, 0.815, {
  torso: -4,
  head: 22,
  nearUpperArm: -44,
  nearForearm: -20,
  farUpperArm: 66,
  farForearm: 90,
  nearThigh: -26,
  nearShin: -110,
});
plant = ankle(plant, 'near', 34);
plant = groundFoot(plant, 'far', PLANT);

/** Where a ball touches the top of the near foot `along` from the ankle: the inside of the laces. */
const ALONG = 0.165;
function onInstep(pose: Pose): Point {
  const j = forwardKinematics(pose);
  const f = (pose.nearFoot * Math.PI) / 180;
  const out = STROKE.foot / 2 + R;
  return [
    j.nearAnkle[0] + pose.facing * (ALONG * Math.sin(f) + out * Math.cos(f)),
    j.nearAnkle[1] - ALONG * Math.cos(f) + out * Math.sin(f),
  ];
}
/** The pose with its near leg moved so the instep touches a ball at `ball`. */
function instepTo(pose: Pose, ball: Point): Pose {
  const a = forwardKinematics(pose).nearAnkle;
  const now = onInstep(pose);
  return legTo(pose, 'near', [a[0] + ball[0] - now[0], a[1] + ball[1] - now[1]]);
}

// Contact below the middle of the ball, the foot under it with the toes
// down and the ankle locked, the leg sweeping up; the body leans back a
// little, the eyes on the ball, the left arm out wide.
const T_CONTACT = 1.28;
let contact = base(-0.57, 0.835, {
  torso: -6,
  head: 20,
  nearUpperArm: -40,
  nearForearm: -14,
  farUpperArm: 78,
  farForearm: 98,
  nearThigh: 50,
  nearShin: 0,
  nearFoot: 20,
});
contact = groundFoot(contact, 'far', PLANT);
contact = instepTo(contact, SPOT);

// The leg straightens up toward the target...
const through = base(-0.53, 0.855, {
  torso: -8,
  head: 14,
  nearUpperArm: -30,
  nearForearm: 0,
  farUpperArm: 70,
  farForearm: 88,
  nearThigh: 70,
  nearShin: 60,
});
// ...and keeps rising, long and high, the foot above the hips.
const top = base(-0.38, 0.88, {
  torso: -10,
  head: 2,
  nearUpperArm: 10,
  nearForearm: 50,
  farUpperArm: 46,
  farForearm: 70,
  nearThigh: 100,
  nearShin: 96,
});

// The kicking ankle's path: from the cocked heel down behind the ball, in
// along the grass (the toe never scrapes it), through the ball and up.
type Pt = [number, number];
const bezier =
  (a: Pt, b: Pt, c: Pt, e: Pt) =>
  (u: number): Pt => {
    const [k0, k1, k2, k3] = [(1 - u) ** 3, 3 * (1 - u) ** 2 * u, 3 * (1 - u) * u * u, u ** 3];
    return [
      k0 * a[0] + k1 * b[0] + k2 * c[0] + k3 * e[0],
      k0 * a[1] + k1 * b[1] + k2 * c[1] + k3 * e[1],
    ];
  };
/** A path walked at a speed changing evenly from v0 to v1: how long it takes, where it is. */
function paced(path: (u: number) => Pt, v0: number, v1: number) {
  const n = 400;
  const pts = Array.from({ length: n + 1 }, (_, i) => path(i / n));
  const len = [0];
  for (let i = 1; i <= n; i++)
    len.push(len[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  const total = len[n]!;
  const T = (2 * total) / (v0 + v1);
  const at = (tau: number): Pt => {
    const s = Math.min(total, v0 * tau + (((v1 - v0) / T) * (tau * tau)) / 2);
    let i = 0;
    while (i < n - 1 && len[i + 1]! < s) i++;
    const f = (s - len[i]!) / (len[i + 1]! - len[i]!);
    return [
      pts[i]![0] + (pts[i + 1]![0] - pts[i]![0]) * f,
      pts[i]![1] + (pts[i + 1]![1] - pts[i]![1]) * f,
    ];
  };
  return { T, at };
}

const joints = (pose: Pose) => forwardKinematics(pose);
const cocked = joints(plant).nearAnkle;
const hit = joints(contact).nearAnkle;
const thr: Pt = [0.12, 0.42];
const peak: Pt = [0.4, 1.12];
/** Ankle speeds, m/s in loop time: slow off the top of the back-swing, fastest at the ball. */
const V_TOP = 2.2;
const V_HIT = 10;
const V_THROUGH = 7;
const downSwing = paced(
  bezier(cocked, [cocked[0] + 0.08, cocked[1] - 0.3], [hit[0] - 0.34, hit[1] + 0.03], hit),
  V_TOP,
  V_HIT,
);
const throughSwing = paced(
  bezier(hit, [hit[0] + 0.14, hit[1] + 0.06], [thr[0] - 0.12, thr[1] - 0.1], thr),
  V_HIT,
  V_THROUGH,
);
const upSwing = paced(
  bezier(thr, [thr[0] + 0.12, thr[1] + 0.12], [peak[0] - 0.06, peak[1] - 0.2], peak),
  V_THROUGH,
  0.6,
);
const T_PLANT = T_CONTACT - downSwing.T;
const T_THROUGH = T_CONTACT + throughSwing.T;
const T_TOP = T_THROUGH + upSwing.T;

/**
 * The strike between two body poses: the body blends with time, the
 * standing foot rolls from flat onto its toe, and the kicking ankle follows
 * its path with the foot locked pointed (relative to the shin).
 */
function strikeKeys(
  from: Pose,
  to: Pose,
  t0: number,
  t1: number,
  ankleAt: (tau: number) => Pt,
  rel: [number, number],
  stand: [number, number],
  step = 0.018,
): Array<[number, Pose]> {
  const n = Math.max(1, Math.round((t1 - t0) / step));
  const keys: Array<[number, Pose]> = [];
  for (let k = 1; k <= n; k++) {
    const t = t0 + ((t1 - t0) * k) / n;
    const s = k / n;
    let pose = mix(from, to, s);
    pose = toeDown(pose, 'far', PLANT + 0.17, stand[0] + (stand[1] - stand[0]) * s);
    pose = legTo(pose, 'near', k === n && to === contact ? hit : ankleAt(t - t0));
    keys.push([t, ankle(pose, 'near', rel[0] + (rel[1] - rel[0]) * s)]);
  }
  return keys;
}
const contactRel = contact.nearFoot - contact.nearShin;
const strikeTrack = [
  ...strikeKeys(plant, contact, T_PLANT, T_CONTACT, downSwing.at, [34, contactRel], [90, 90]),
  ...strikeKeys(
    contact,
    through,
    T_CONTACT,
    T_THROUGH,
    throughSwing.at,
    [contactRel, 42],
    [90, 86],
  ),
  ...strikeKeys(through, top, T_THROUGH, T_TOP, upSwing.at, [42, 40], [86, 72], 0.024),
];

// The kicking foot comes down ahead and takes the weight.
const LAND = 0.06;
let landKick = base(-0.14, 0.85, {
  torso: 2,
  head: -6,
  nearUpperArm: -10,
  nearForearm: 20,
  farUpperArm: 30,
  farForearm: 60,
});
landKick = groundFoot(landKick, 'near', LAND);
landKick = toeDown(landKick, 'far', PLANT + 0.17, 50);

// The left foot comes through; standing, watching the ball fly.
let settle = base(0.2, 0.88, {
  torso: 0,
  head: -14,
  nearUpperArm: 4,
  nearForearm: 20,
  farUpperArm: -4,
  farForearm: 14,
});
settle = groundFoot(settle, 'near', LAND);
settle = groundFoot(settle, 'far', 0.3);

// ── Walking back to the mark ──

/** Arms swinging against the legs: the arm opposite the leading leg forward. */
const walkArms = (lead: Side, k: number): Partial<Pose> =>
  lead === 'near'
    ? {
        nearUpperArm: -14 * k,
        nearForearm: -14 * k + 16,
        farUpperArm: 16 * k,
        farForearm: 16 * k + 26,
      }
    : {
        nearUpperArm: 16 * k,
        nearForearm: 16 * k + 26,
        farUpperArm: -14 * k,
        farForearm: -14 * k + 16,
      };

/** Heel strike facing f: the lead heel down at heelX, the other foot on its toe at toeX. */
function strike(f: 1 | -1, lead: Side, heelX: number, toeX: number): Pose {
  let w = base(heelX - f * 0.26, 0.865, { facing: f, torso: 3, head: 4, ...walkArms(lead, 1) });
  w = heelDown(w, lead, heelX, 104);
  return toeDown(w, other(lead), toeX, 60);
}
/** Mid-stance facing f: flat on the stance foot, the other leg swinging through. */
function midStance(f: 1 | -1, stance: Side, ankleX: number, over = 0.03): Pose {
  let w = base(ankleX + f * over, 0.9, { facing: f, torso: 3, head: 4, ...walkArms(stance, 0.1) });
  w = groundFoot(w, stance, ankleX);
  const swingSide = other(stance);
  w = { ...w, [`${swingSide}Thigh`]: 16, [`${swingSide}Shin`]: -40 };
  return ankle(w, swingSide, 100);
}

// Turning round: the weight onto the left foot under the hips, the right
// lifts, and the body pivots on the planted foot (a turn is one segment:
// the facing passes through 0 and the figure squeezes flat).
const PIVOT = 0.3;
const pivot = midStance(1, 'far', PIVOT, 0);

const p = d.player();
p.at(0, start)
  .move(0.32, lean, { keys: 2, ease: 'in' })
  .move(0.48, swing, { keys: 3, ease: 'linear', lift: 0.05 });
landOn(p, 0.62, land1, 'near', { keys: 1, ease: 'linear', lift: 0.04 }, 0.03, 0.025)
  .move(0.72, mid1, { keys: 2, ease: 'linear' })
  .move(0.85, off1, { keys: 1, ease: 'linear' })
  .move(0.98, bound, { keys: 1, ease: 'linear' })
  .move(T_PLANT, plant, { keys: 1, ease: 'linear', lift: 0.03 });
for (const [t, pose] of strikeTrack) p.at(t, pose);
landOn(p, 1.78, landKick, 'near', { keys: 4, ease: 'linear', lift: 0.04 });
liftOff(p, 2.1, settle, 'far');
landOn(p, 2.1, settle, 'far', { keys: 2, ease: 'out', lift: 0.05 })
  .hold(2.5)
  .move(2.72, pivot, { keys: 1, lift: 0.05 })
  .move(2.94, { ...pivot, facing: -1 }, { keys: 0, ease: 'inOut' });

// Five steps back to the mark, facing left.
const heels = [0.03, -0.57, -1.17, -1.77, -2.37];
let t = 2.94;
let trailToe = PIVOT - 0.17;
let lead: Side = 'near';
heels.forEach((heel, k) => {
  const first = k === 0;
  const last = k === heels.length - 1;
  landOn(p, t + (first ? 0.28 : 0.24), strike(-1, lead, heel, trailToe), lead, {
    keys: 4,
    ease: 'linear',
    lift: 0.05,
  });
  const ankleX = heel - 0.05;
  t += first ? 0.56 : 0.52;
  // The last step brakes: linear onto the foot, then the hips settle over it.
  p.move(t, midStance(-1, lead, ankleX, last ? -0.04 : 0.03), { keys: 2, ease: 'linear' });
  if (last) {
    t += 0.16;
    p.move(t, midStance(-1, lead, ankleX, 0), { keys: 1, ease: 'out' });
  }
  trailToe = ankleX - 0.17;
  lead = other(lead);
});
// Round again on the right foot, and the left steps forward to the mark.
const ending = midStance(-1, 'near', heels[heels.length - 1]! - 0.05, 0);
p.move(t + 0.22, { ...ending, facing: 1 }, { keys: 0, ease: 'inOut' });
p.move(t + 0.6, start, { keys: 2, lift: 0.04 }).hold(D);

// ── The ball ──
// 16 m/s real at 40° (a 20 m pass), slowed 1.3×; out of the frame at the top
// right, then a new ball on the spot.
const V = 16 / SLOW;
const A = (40 * Math.PI) / 180;
const flight = (tau: number): Point => [
  SPOT[0] + V * Math.cos(A) * tau,
  SPOT[1] + V * Math.sin(A) * tau - (d.gravity * tau * tau) / 2,
];
const T_GONE = 0.7;
const b = d.ball('football');
b.at(0, SPOT)
  .hold(T_CONTACT)
  .fly(T_CONTACT + T_GONE, flight(T_GONE))
  .hide(4.0, SPOT)
  .hold(D);

d.cue(0, 0)
  .cue(0.3, 1)
  .cue(T_PLANT + 0.03, 2)
  .cue(2.5, 3)
  .cue(6.2, 0);
// The still: just after the contact, the ball climbing and the leg rising after it.
d.poster(1.38);

export default d.build();
