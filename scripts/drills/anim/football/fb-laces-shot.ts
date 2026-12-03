/**
 * fb-laces-shot: a driven shot with the laces, low into the corner.
 *
 * A right-footed player stands at a mark two strides behind the ball, runs
 * up (a right step, then a long last stride onto the left foot), plants the
 * standing (far) foot beside the ball with its toes level with the ball's
 * centre, and swings the kicking (near) leg from high behind, the heel by the
 * buttock, down through the middle of the ball: toes down, ankle locked,
 * knee over the ball and chest over the knee. The leg goes on through toward
 * the goal before it rises; the player springs off the standing foot and
 * lands on the kicking foot. The ball flies low into the net and drops; the
 * player watches it, turns, walks back to the mark (the ball is hidden in
 * the net and a new one appears on the spot once the player has passed it),
 * turns again and sets up for the next shot.
 *
 * Distances: the text shoots from 14 m and the brief draws 8 m in a 13 m
 * frame; the framing rule (at most 9 m with one figure, 6–8 better) puts
 * the goal 3.6 m from the ball in an 8.1 m view, so the figure reads on the
 * card. The run-up is real (the mark 2 m behind the ball).
 *
 * The strike (check it with `sheet.ts fb-laces-shot --speeds`): the kicking
 * ankle follows a drawn path, slow off the top of the back-swing (2.2 m/s),
 * accelerating evenly to 11 m/s at the ball, 7.5 m/s as the leg straightens
 * toward the goal, and slowing to the top of the follow-through; the ankle
 * stays locked (the foot's angle is kept relative to the shin) and the toe
 * clears the grass all the way. The side view draws "toes down" as a foot
 * pointing almost straight down, the laces facing the ball's middle.
 *
 * The ball: three-quarter power (the tips), 16 m/s real and 9° up, entering
 * the net 0.4 m high; the net stops it in 0.1 s and it drops. The whole loop
 * is slowed 1.3×, so the flight falls with g / 1.69.
 *
 * Deviations from the brief: the contact is at 1.22 s, not 1.0 (a real
 * run-up from a standing start, slowed 1.3×); the walk back is five steps
 * with a pivot turn at each end (a turn is one segment: the facing passes
 * through 0). The run-up's slight angle cannot be drawn from the side.
 *
 * Cues: step 1 (set-up) while the player waits at the mark, step 2 the run-up
 * and the plant, step 3 the strike and the landing, step 4 (repeat and count)
 * the walk back to the next ball. The poster is the contact.
 */
import { BALL_RADIUS, forwardKinematics, type Point } from '../../../../src/lib/drills/motion';
import { ankle, footToBall, groundFoot, heelDown, legTo, toeDown, type Side } from '../../ik';
import { drill, mix, type FigureTrack, type MoveOptions, type Pose } from '../../kit';

const D = 6;
const SLOW = 1.3;
const R = BALL_RADIUS.football;
const SPOT: Point = [0, R];
const GOAL = 3.6;
/** The standing foot's ankle: beside the ball, its toes level with the ball's centre. */
const PLANT = -0.16;

const d = drill({ duration: D, view: [-2.8, 5.3], surface: 'grass', slow: SLOW });
d.prop({ kind: 'goal', x: GOAL, side: 'right' });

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

// ── The run-up: a right-footed player, two strides and a long last one ──

// At the mark: the left (far) foot forward, the right on its toe behind,
// eyes on the ball.
let start = base(-2.0, 0.87, {
  torso: 8,
  head: 18,
  nearUpperArm: -6,
  nearForearm: 24,
  farUpperArm: 10,
  farForearm: 34,
});
start = groundFoot(start, 'far', -1.86);
start = toeDown(start, 'near', -2.12, 64);

// Leaning into the run, the back heel rising; the left arm starts forward.
let lean = base(-1.91, 0.85, {
  torso: 18,
  head: 16,
  nearUpperArm: -24,
  nearForearm: 20,
  farUpperArm: 26,
  farForearm: 80,
});
lean = groundFoot(lean, 'far', -1.86);
lean = toeDown(lean, 'near', -2.12, 46);

// The right foot swings through under the body, the left heel rising.
let swing = base(-1.7, 0.865, {
  torso: 17,
  head: 14,
  nearUpperArm: -10,
  nearForearm: 46,
  farUpperArm: 12,
  farForearm: 70,
});
swing = toeDown(swing, 'far', -1.69, 64);
swing = ankle(legTo(swing, 'near', [-1.66, 0.26]), 'near', 98);

// The right foot lands ahead; the left pushes off its toe. Left arm forward.
let land1 = base(-1.45, 0.84, {
  torso: 15,
  head: 14,
  nearUpperArm: -34,
  nearForearm: 20,
  farUpperArm: 34,
  farForearm: 100,
});
land1 = groundFoot(land1, 'near', -1.2);
land1 = toeDown(land1, 'far', -1.69, 46);

// Over the right foot, the left knee driving through.
let mid1 = base(-1.24, 0.825, {
  torso: 14,
  head: 14,
  nearUpperArm: -4,
  nearForearm: 60,
  farUpperArm: 4,
  farForearm: 64,
});
mid1 = groundFoot(mid1, 'near', -1.2);
mid1 = ankle(legTo(mid1, 'far', [-1.4, 0.27]), 'far', 86);

// The right foot pushes off for the last, long stride. Right arm forward.
let off1 = base(-0.98, 0.86, {
  torso: 12,
  head: 16,
  nearUpperArm: 30,
  nearForearm: 100,
  farUpperArm: -30,
  farForearm: 20,
});
off1 = toeDown(off1, 'near', -1.03, 44);
off1 = ankle(legTo(off1, 'far', [-0.76, 0.34]), 'far', 96);

// In the air: the kicking leg folds back, heel toward the buttock; the
// standing leg reaches for its spot; the left arm swings up and out.
let bound = base(-0.61, 0.89, {
  torso: 6,
  head: 18,
  nearUpperArm: 0,
  nearForearm: 50,
  farUpperArm: 30,
  farForearm: 70,
});
bound = ankle(legTo(bound, 'near', [-1.06, 0.56]), 'near', 32);
bound = ankle(legTo(bound, 'far', [-0.3, 0.16]), 'far', 100);

// The plant: the standing foot flat beside the ball, the kicking leg cocked
// high behind, the left arm out for balance.
let plant = base(-0.44, 0.835, {
  torso: 4,
  head: 22,
  nearUpperArm: -46,
  nearForearm: -22,
  farUpperArm: 62,
  farForearm: 88,
  nearThigh: -30,
  nearShin: -116,
});
plant = ankle(plant, 'near', 32);
plant = groundFoot(plant, 'far', PLANT);

// Contact: the laces through the middle of the ball, toes down, ankle
// locked, the knee over the ball and the chest over the knee.
const T_CONTACT = 1.22;
let contact = base(-0.22, 0.842, {
  torso: 18,
  head: 30,
  nearUpperArm: -50,
  nearForearm: -28,
  farUpperArm: 64,
  farForearm: 88,
  nearThigh: 40,
  nearShin: -40,
  nearFoot: 5,
});
contact = groundFoot(contact, 'far', PLANT);
contact = footToBall(contact, 'near', 'laces', SPOT);

// Through the ball: the leg straightens toward the goal, foot still pointed;
// the standing heel starts to rise.
const through = base(-0.19, 0.85, {
  torso: 12,
  head: 24,
  nearUpperArm: -36,
  nearForearm: -6,
  farUpperArm: 60,
  farForearm: 84,
  nearThigh: 56,
  nearShin: 46,
});
// The top of the follow-through: up toward the target, on the standing toes.
const top = base(-0.02, 0.875, {
  torso: 8,
  head: 18,
  nearUpperArm: -10,
  nearForearm: 30,
  farUpperArm: 30,
  farForearm: 60,
  nearThigh: 78,
  nearShin: 62,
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
const thr: Pt = [0.36, 0.3];
const peak: Pt = [0.74, 0.58];
/** Ankle speeds, m/s in loop time: slow off the top of the back-swing, fastest at the ball. */
const V_TOP = 2.2;
const V_HIT = 11;
const V_THROUGH = 7.5;
const downSwing = paced(
  bezier(cocked, [cocked[0] + 0.1, cocked[1] - 0.28], [hit[0] - 0.4, hit[1] + 0.01], hit),
  V_TOP,
  V_HIT,
);
const throughSwing = paced(
  bezier(hit, [hit[0] + 0.22, hit[1] + 0.01], [thr[0] - 0.16, thr[1] - 0.05], thr),
  V_HIT,
  V_THROUGH,
);
const upSwing = paced(
  bezier(thr, [thr[0] + 0.16, thr[1] + 0.05], [peak[0] - 0.1, peak[1] - 0.1], peak),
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
  ...strikeKeys(plant, contact, T_PLANT, T_CONTACT, downSwing.at, [32, contactRel], [90, 90]),
  ...strikeKeys(
    contact,
    through,
    T_CONTACT,
    T_THROUGH,
    throughSwing.at,
    [contactRel, 44],
    [90, 80],
  ),
  ...strikeKeys(through, top, T_THROUGH, T_TOP, upSwing.at, [44, 40], [80, 56], 0.03),
];

// Off the standing foot: the kicking leg comes down to land.
let hop = base(0.15, 0.895, {
  torso: 12,
  head: 14,
  nearUpperArm: -20,
  nearForearm: 14,
  farUpperArm: 30,
  farForearm: 72,
  nearThigh: 34,
  nearShin: 12,
});
hop = ankle(hop, 'near', 88);
hop = ankle(legTo(hop, 'far', [-0.14, 0.3]), 'far', 74);

// Landing on the kicking foot, the standing leg trailing behind.
const LAND = 0.5;
let landKick = base(0.33, 0.83, {
  torso: 15,
  head: 12,
  nearUpperArm: -24,
  nearForearm: 8,
  farUpperArm: 30,
  farForearm: 76,
});
landKick = groundFoot(landKick, 'near', LAND);
landKick = ankle(legTo(landKick, 'far', [0.0, 0.32]), 'far', 66);

// The left foot comes through beside it; standing, watching the net.
let settle = base(0.54, 0.88, {
  torso: 4,
  head: 4,
  nearUpperArm: 4,
  nearForearm: 20,
  farUpperArm: -4,
  farForearm: 14,
});
settle = groundFoot(settle, 'near', LAND);
settle = groundFoot(settle, 'far', 0.58);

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
const PIVOT = 0.58;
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
p.move(1.56, hop, { keys: 1, ease: 'linear' }).move(1.7, landKick, {
  keys: 1,
  ease: 'linear',
  lift: 0.03,
});
landOn(p, 2.0, settle, 'far', { keys: 2, ease: 'out', lift: 0.05 })
  .hold(2.15)
  .move(2.38, pivot, { keys: 1, lift: 0.05 })
  .move(2.6, { ...pivot, facing: -1 }, { keys: 0, ease: 'inOut' });

// Five steps back to the mark, facing left.
const heels = [0.27, -0.36, -0.99, -1.62, -2.24];
let t = 2.6;
let trailToe = PIVOT - 0.17;
let lead: Side = 'near';
heels.forEach((heel, k) => {
  const first = k === 0;
  const last = k === heels.length - 1;
  landOn(p, t + (first ? 0.26 : 0.22), strike(-1, lead, heel, trailToe), lead, {
    keys: 4,
    ease: 'linear',
    lift: 0.05,
  });
  const ankleX = heel - 0.05;
  t += first ? 0.52 : 0.48;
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
p.move(5.75, start, { keys: 2, lift: 0.04 }).hold(D);

// ── The ball ──
const b = d.ball('football');
b.at(0, SPOT).hold(T_CONTACT);
// A low drive at three-quarter power, 16 m/s, rising a little into the net.
const NET_Y = 0.42;
const netX = GOAL + 1.6 * (1 - NET_Y / 2.44) - 0.16;
const T_NET = T_CONTACT + (netX / 16) * SLOW;
b.fly(T_NET, [netX, NET_Y])
  .at(T_NET + 0.09, [netX + 0.12, NET_Y - 0.02], 'out')
  .fly(T_NET + 0.09 + Math.sqrt((2 * (NET_Y - 0.02 - R)) / d.gravity), [netX + 0.1, R])
  .hold(2.6)
  .hide(4.0, SPOT)
  .hold(D);

d.cue(0, 0)
  .cue(0.3, 1)
  .cue(T_PLANT + 0.03, 2)
  .cue(2.15, 3)
  .cue(5.5, 0);
d.poster(T_CONTACT);

export default d.build();
