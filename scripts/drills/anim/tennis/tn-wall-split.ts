/**
 * tn-wall-split: the split step timed to the ball hitting the wall.
 *
 * The player faces right, no racket, on the mark 5 m from a wall, on the
 * balls of the feet, the ball in the right (near) hand. An underarm throw at
 * the wall; the arm comes back down as the knees dip; the player hops a few
 * centimetres so they are in the air as the ball hits the wall; both feet
 * land at once, wide and low, and the first step toward the ball starts
 * straight from that landing; two quick steps, and both hands catch the
 * ball in front at thigh height, near the top of its one bounce. Then they
 * walk back to the mark facing the wall, the ball in both hands, and take
 * it back in the throwing hand.
 *
 * The ball is solved, not drawn: an 8.5 m/s underarm throw from the hand,
 * the wall hit 1.15 m up, a wall that keeps 70 % of the speed, a bounce that
 * keeps 75 % of the vertical and 80 % of the horizontal speed, and the catch
 * just before the top of the bounce: the ball lands 1.9 m from the wall and
 * is caught 1.55 m in front of the mark (the brief's numbers). The hand is
 * as fast as the ball when it lets go. While held, the ball rides in the
 * hand, keyed every few hundredths of a second.
 *
 * The action is slowed 1.5× (flights fall with g / 1.5²), so the hop and
 * the landing read: an 8 cm hop, the toes about 7 cm off the court, about
 * 0.27 s in the air (real). The toes touch with the knees already giving
 * and the landing soaks up the fall at the speed it falls, flowing straight
 * into the first step. From the touchdown on the body is keyed from smooth
 * curves of time (the pelvis, each foot's plant or swing), so nothing stops
 * that should not: the run speeds up and brakes into the catch, the hands
 * slow into the ball, and the walk back flows from step to step, each foot
 * landing on its toe and lowering its heel, at an unhurried pace.
 *
 * A side view cannot show the feet wider than the shoulders (that width is
 * across the picture): the stance shows its width front to back, and the
 * landing is wider and lower than the ready position.
 *
 * The view is 6.4 m: the real 5 m to the wall, nothing compressed. The
 * poster is the player in the air as the ball hits the wall.
 */
import { RIG, type Point } from '../../../../src/lib/drills/motion';
import { armTo, groundFoot, jointsOf, legTo, toeDown, type Side } from '../../ik';
import { G, drill, type Pose } from '../../kit';

const D = 5;
const SLOW = 1.5;
const WALL = 5.0;
const R = 0.065;
/** Gravity in loop time. */
const g = G / (SLOW * SLOW);

const d = drill({ duration: D, view: [-0.85, 5.55], surface: 'hard', slow: SLOW });
d.prop({ kind: 'wall', x: WALL, side: 'right', height: 3 });

// ── Poses ──

/**
 * A foot: flat with its ankle at x; on its toe at x (heel up, the foot at
 * `foot` degrees); or in the air, its ankle at a point and the foot at an
 * absolute angle (kept inside what an ankle bends).
 */
type Foot = { flat: number } | { toe: number; foot: number } | { air: Point; foot: number };

interface Body {
  x: number;
  y: number;
  torso: number;
  head: number;
  near: Foot;
  far: Foot;
  /** Upper arm and forearm angles, near then far. */
  arms: [number, number, number, number];
}

const SHIN = { near: 'nearShin', far: 'farShin' } as const;
const FOOT = { near: 'nearFoot', far: 'farFoot' } as const;

function place(p: Pose, side: Side, f: Foot): Pose {
  if ('flat' in f) return groundFoot(p, side, f.flat);
  if ('toe' in f) return toeDown(p, side, f.toe, f.foot);
  const q = legTo(p, side, f.air);
  const shin = q[SHIN[side]];
  return { ...q, [FOOT[side]]: Math.min(shin + 125, Math.max(shin + 30, f.foot)) };
}

function body(b: Body): Pose {
  let p: Pose = {
    x: b.x,
    y: b.y,
    facing: 1,
    torso: b.torso,
    head: b.head,
    nearUpperArm: b.arms[0],
    nearForearm: b.arms[1],
    farUpperArm: b.arms[2],
    farForearm: b.arms[3],
    nearThigh: 0,
    nearShin: 0,
    nearFoot: 90,
    farThigh: 0,
    farShin: 0,
    farFoot: 90,
  };
  p = place(p, 'near', b.near);
  return place(p, 'far', b.far);
}

/** Where the ball sits in a hand: in the palm, on the forearm's front side. */
function inHand(pose: Pose, side: Side): Point {
  const j = jointsOf(pose);
  const hand = side === 'near' ? j.nearHand : j.farHand;
  const fore = (side === 'near' ? pose.nearForearm : pose.farForearm) * (Math.PI / 180);
  return [hand[0] + 0.07 * Math.cos(fore), hand[1] + 0.07 * Math.sin(fore)];
}

/** Both hands under the ball, cupping it, the ball's centre at `ball`. */
function cup(pose: Pose, ball: Point): Pose {
  const p = armTo(pose, 'near', [ball[0] + 0.02, ball[1] - 0.075]);
  return armTo(p, 'far', [ball[0] - 0.045, ball[1] - 0.06]);
}

/** On the mark, on the balls of the feet: the toes here, the heels just up. */
const MARK_NEAR = 0.31;
const MARK_FAR = 0.05;
const BALLS = 80;
const onMark = { near: { toe: MARK_NEAR, foot: BALLS }, far: { toe: MARK_FAR, foot: BALLS } };

// Ready on the mark: knees bent, weight forward, the ball in the right hand
// in front of the hip, the left hand by it.
const ready = body({ x: 0, y: 0.8, torso: 14, head: 6, ...onMark, arms: [12, 62, 18, 70] });

// The underarm throw: the arm swings back as the weight settles back...
const windUp = body({
  x: -0.04,
  y: 0.785,
  torso: 14,
  head: 8,
  ...onMark,
  arms: [-62, -44, 40, 84],
});
// ...then through, low to high, the weight coming forward: the ball leaves
// the hand in front of the hip, rising, and the arm follows it up.
const release = body({
  x: 0.04,
  y: 0.8,
  torso: 12,
  head: 8,
  near: { toe: MARK_NEAR, foot: BALLS },
  far: { toe: MARK_FAR, foot: 66 },
  arms: [16, 34, -10, 40],
});
const follow = body({
  x: 0.06,
  y: 0.81,
  torso: 10,
  head: 6,
  near: { toe: MARK_NEAR, foot: BALLS },
  far: { toe: MARK_FAR, foot: 64 },
  arms: [52, 84, -14, 36],
});

// ── The ball's flight, solved from the hand at the release ──
const REL = inHand(release, 'near');
const VX = 8.5;
const KEEP = 0.7;
const WALL_Y = 1.15;
const wallX = WALL - R;
const t1 = (wallX - REL[0]) / VX;
const vy0 = (WALL_Y - REL[1] + (G * t1 * t1) / 2) / t1;
const vyWall = vy0 - G * t1;
const t2 = (vyWall + Math.sqrt(vyWall * vyWall + 2 * G * (WALL_Y - R))) / G;
const bounceX = wallX - KEEP * VX * t2;
const vyUp = -0.75 * (vyWall - G * t2);
const tCatch = (0.85 * vyUp) / G;
const CATCH: Point = [
  bounceX - 0.8 * KEEP * VX * tCatch,
  R + vyUp * tCatch - (G * tCatch * tCatch) / 2,
];

const T_REL = 0.95;
const T_WALL = T_REL + t1 * SLOW;
const T_BOUNCE = T_WALL + t2 * SLOW;
const T_CATCH = T_BOUNCE + tCatch * SLOW;

// ── The split step ──
// The arm comes back down as the knees dip; the push up onto the toes; a
// hop of 8 cm that peaks as the ball hits the wall, the feet still pointed
// from the push and moving apart in the air; the toes touch with the knees
// already giving, and the landing soaks up the fall, wide and low.
const dip = body({ x: 0.02, y: 0.765, torso: 16, head: 8, ...onMark, arms: [8, 62, 12, 66] });
const push = body({
  x: 0.02,
  y: 0.875,
  torso: 12,
  head: 6,
  near: { toe: MARK_NEAR, foot: 56 },
  far: { toe: MARK_FAR, foot: 56 },
  arms: [18, 76, 22, 80],
});
const HOP = 0.08;
/** The pelvis as the toes touch down: a little lower than at the push. */
const TOUCH_Y = 0.85;
const T_RISE = Math.sqrt((2 * HOP) / g);
const T_FALL = Math.sqrt((2 * (push.y + HOP - TOUCH_Y)) / g);
/** How fast the body falls as the toes touch: the landing takes it from there. */
const V_TOUCH = g * T_FALL;
const LAND_NEAR = 0.39;
const LAND_FAR = -0.02;
const top = body({
  x: 0.03,
  y: push.y + HOP,
  torso: 12,
  head: 6,
  // Still pointed from the push, the legs a little tucked: the toes clear about 7 cm.
  near: { air: [(MARK_NEAR + LAND_NEAR) / 2 - 0.15, 0.04 + HOP + 0.07], foot: 62 },
  far: { air: [(MARK_FAR + LAND_FAR) / 2 - 0.15, 0.04 + HOP + 0.07], foot: 62 },
  arms: [20, 78, 24, 82],
});

const T_TAKEOFF = T_WALL - T_RISE;
const T_TOUCH = T_WALL + T_FALL;

// ── From the landing: two quick steps, the catch, the walk back ──
// Written as curves of time, every key on them, so nothing stops that
// should not: the landing soaks up the fall and the first step starts from
// it, the run speeds up and brakes into the catch, and the walk back flows
// from one step into the next.

/** A smooth curve through knots [t, value] (monotone cubic: no overshoot), with end slopes. */
function smooth(knots: Array<[number, number]>, start = 0, end = 0): (t: number) => number {
  const n = knots.length;
  const slope: number[] = knots.map((_, i) => {
    if (i === 0) return start;
    if (i === n - 1) return end;
    const [t0, v0] = knots[i - 1]!;
    const [t1, v1] = knots[i]!;
    const [t2, v2] = knots[i + 1]!;
    const a = (v1 - v0) / (t1 - t0);
    const b = (v2 - v1) / (t2 - t1);
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return (t: number) => {
    if (t <= knots[0]![0]) return knots[0]![1];
    if (t >= knots[n - 1]![0]) return knots[n - 1]![1];
    let i = 0;
    while (t > knots[i + 1]![0]) i++;
    const [t0, v0] = knots[i]!;
    const [t1, v1] = knots[i + 1]!;
    const h = t1 - t0;
    const u = (t - t0) / h;
    const h00 = 2 * u ** 3 - 3 * u ** 2 + 1;
    const h10 = u ** 3 - 2 * u ** 2 + u;
    const h01 = -2 * u ** 3 + 3 * u ** 2;
    const h11 = u ** 3 - u ** 2;
    return h00 * v0 + h10 * h * slope[i]! + h01 * v1 + h11 * h * slope[i + 1]!;
  };
}

/** Between keyframes [t, values], linearly (several numbers at once). */
function frames(knots: Array<[number, number[]]>): (t: number) => number[] {
  return (t: number) => {
    if (t <= knots[0]![0]) return knots[0]![1];
    const last = knots[knots.length - 1]!;
    if (t >= last[0]) return last[1];
    let i = 0;
    while (t > knots[i + 1]![0]) i++;
    const [t0, a] = knots[i]!;
    const [t1, b] = knots[i + 1]!;
    const u = (t - t0) / (t1 - t0);
    return a.map((v, k) => v + (b[k]! - v) * u);
  };
}

/**
 * One foot over time: planted on its toe (the heel rising and falling),
 * planted flat, or swinging from where it was to where it lands, on an arc
 * that leaves and arrives straight up and down, so it never scrapes or
 * slides.
 */
type FootPhase =
  | { t0: number; t1: number; toe: number; angle: [number, number] }
  | { t0: number; t1: number; flat: number }
  | { t0: number; t1: number; land: { toe: number; angle: number } | { flat: number }; lift: number };

const toeAnkle = (toe: number, angle: number): Point => [
  toe - RIG.toe * Math.sin((angle * Math.PI) / 180),
  RIG.sole + RIG.toe * Math.cos((angle * Math.PI) / 180),
];
const ease3 = (u: number) => u * u * (3 - 2 * u);

function footAt(phases: FootPhase[], t: number): Foot {
  const found = phases.findIndex((ph) => t <= ph.t1);
  const i = found === -1 ? phases.length - 1 : found;
  const ph = phases[i]!;
  const u = Math.min(1, Math.max(0, (t - ph.t0) / (ph.t1 - ph.t0)));
  if ('toe' in ph) return { toe: ph.toe, foot: ph.angle[0] + (ph.angle[1] - ph.angle[0]) * ease3(u) };
  if ('flat' in ph) return { flat: ph.flat };
  // A swing: from the end of the phase before to the landing.
  const before = phases[i - 1]!;
  const fromAnkle: Point =
    'toe' in before ? toeAnkle(before.toe, before.angle[1]) : [(before as { flat: number }).flat, RIG.sole];
  const fromAngle = 'toe' in before ? before.angle[1] : 90;
  const toAnkle: Point = 'toe' in ph.land ? toeAnkle(ph.land.toe, ph.land.angle) : [ph.land.flat, RIG.sole];
  const toAngle = 'toe' in ph.land ? ph.land.angle : 90;
  const x = fromAnkle[0] + (toAnkle[0] - fromAnkle[0]) * ease3(u);
  const y = fromAnkle[1] + (toAnkle[1] - fromAnkle[1]) * u + ph.lift * Math.sin(Math.PI * u);
  return { air: [x, y], foot: fromAngle + (toAngle - fromAngle) * u };
}

// The run, τ after the toes touch down. The far (back) foot pushes off at
// the bottom of the landing and drives through to STEP1; the near foot
// pushes off as it lands and reaches to STEP2, the body sinking into a
// short lunge as both hands meet the ball.
const STEP1 = 0.62; // the far foot lands flat here (its ankle)
const STEP2 = 1.3; // then the near foot
const RUN = T_CATCH - T_TOUCH;
const F_OFF = 0.16;
const F_ON = 0.36;
const N_OFF = 0.4;
const N_ON = RUN - 0.075;

/** The pelvis along the run: from rest it speeds up, then brakes hard into the catch. */
const runX = (() => {
  const steps = 400;
  const v = (u: number) => u * (1 - u) ** 0.6;
  const acc: number[] = [0];
  for (let k = 1; k <= steps; k++) acc.push(acc[k - 1]! + v((k - 0.5) / steps) / steps);
  const total = acc[steps]!;
  return (tau: number) => {
    const u = Math.min(1, Math.max(0, tau / RUN)) * steps;
    const k = Math.min(steps - 1, Math.floor(u));
    const s = acc[k]! + (acc[k + 1]! - acc[k]!) * (u - k);
    return 0.04 + (1.12 - 0.04) * (s / total);
  };
})();
/** Its height: the fall soaked up, a running height, then down into the lunge. */
const runY = smooth(
  [
    [0, TOUCH_Y],
    [0.15, 0.772],
    [0.42, 0.818],
    [RUN, 0.72],
  ],
  -V_TOUCH,
  0,
);
const runBody = frames([
  // torso, head, then the arms: near upper, near fore, far upper, far fore
  [0, [14, 6, 20, 78, 24, 82]],
  [0.15, [18, 8, 14, 74, 26, 84]],
  [0.27, [22, 10, 30, 96, -24, 40]],
  [0.42, [20, 12, -8, 44, 22, 88]],
  [0.56, [22, 16, 20, 64, 10, 56]],
  [N_ON, [27, 25, 30, 50, 26, 46]],
  [RUN, [30, 30, 30, 50, 26, 46]],
]);
const runNear: FootPhase[] = [
  { t0: 0, t1: N_OFF, toe: LAND_NEAR, angle: [66, 52] },
  { t0: N_OFF, t1: N_ON, land: { flat: STEP2 }, lift: 0.1 },
  { t0: N_ON, t1: RUN + 1, flat: STEP2 },
];
const runFar: FootPhase[] = [
  { t0: 0, t1: F_OFF, toe: LAND_FAR, angle: [66, 56] },
  { t0: F_OFF, t1: F_ON, land: { flat: STEP1 }, lift: 0.12 },
  { t0: F_ON, t1: 0.46, flat: STEP1 },
  { t0: 0.46, t1: RUN, toe: STEP1 + RIG.toe, angle: [90, 52] },
  { t0: RUN, t1: RUN + 1, toe: STEP1 + RIG.toe, angle: [52, 56] },
];
function runBase(tau: number): Pose {
  const [torso, head, ...arms] = runBody(tau);
  return body({
    x: runX(tau),
    y: runY(tau),
    torso: torso!,
    head: head!,
    near: footAt(runNear, tau),
    far: footAt(runFar, tau),
    arms: arms as [number, number, number, number],
  });
}
const catchPose = cup(runBase(RUN), CATCH);
const ARMS = ['nearUpperArm', 'nearForearm', 'farUpperArm', 'farForearm'] as const;
/** The run, the arms reaching from their running swing to the catch over its last steps. */
function runPose(tau: number): Pose {
  const pose = runBase(tau);
  const w = ease3(Math.min(1, Math.max(0, (tau - 0.48) / (RUN - 0.48))));
  if (w === 0) return pose;
  const out: Pose = { ...pose };
  for (const arm of ARMS) out[arm] = pose[arm] + (catchPose[arm] - pose[arm]) * w;
  return out;
}
// The hands give with the ball, drawing it in.
const give = cup(
  body({
    x: 1.09,
    y: 0.74,
    torso: 26,
    head: 26,
    near: { flat: STEP2 },
    far: { toe: STEP1 + RIG.toe, foot: 56 },
    arms: [24, 60, 20, 56],
  }),
  [CATCH[0] - 0.12, CATCH[1] + 0.06],
);

// The walk back to the mark, facing the wall, the ball in both hands, from
// the give: the front foot pushes back out of the lunge, then four steps
// back, each foot landing on its toe and lowering its heel as the other
// passes, the last two short to stop on the mark.
const W0 = T_CATCH + 0.18;
const walkX = smooth([
  [W0, 1.09],
  [W0 + 0.47, 0.82],
  [W0 + 0.87, 0.57],
  [W0 + 1.3, 0.33],
  [W0 + 1.73, 0.1],
  [D, 0],
]);
const walkY = smooth([
  [W0, 0.74],
  [W0 + 0.47, 0.83],
  [W0 + 0.67, 0.84],
  [W0 + 0.87, 0.832],
  [W0 + 1.08, 0.842],
  [W0 + 1.3, 0.832],
  [W0 + 1.52, 0.838],
  [W0 + 1.73, 0.82],
  [D, 0.8],
]);
const walkLean = smooth([
  [W0, 26],
  [W0 + 0.5, 9],
  [W0 + 1.73, 9],
  [D, 14],
]);
const walkNear: FootPhase[] = [
  { t0: W0 - 1, t1: W0 + 0.06, flat: STEP2 },
  { t0: W0 + 0.06, t1: W0 + 0.47, land: { toe: 0.7, angle: 64 }, lift: 0.08 },
  { t0: W0 + 0.47, t1: W0 + 0.92, toe: 0.7, angle: [64, 88] },
  { t0: W0 + 0.92, t1: W0 + 1.3, land: { toe: MARK_NEAR, angle: 66 }, lift: 0.07 },
  { t0: W0 + 1.3, t1: D, toe: MARK_NEAR, angle: [66, BALLS] },
];
const walkFar: FootPhase[] = [
  { t0: W0 - 1, t1: W0 + 0.5, toe: STEP1 + RIG.toe, angle: [56, 64] },
  { t0: W0 + 0.5, t1: W0 + 0.87, land: { toe: 0.46, angle: 64 }, lift: 0.07 },
  { t0: W0 + 0.87, t1: W0 + 1.34, toe: 0.46, angle: [64, 86] },
  { t0: W0 + 1.34, t1: W0 + 1.73, land: { toe: MARK_FAR, angle: 66 }, lift: 0.06 },
  { t0: W0 + 1.73, t1: D, toe: MARK_FAR, angle: [66, BALLS] },
];
/** Where the hands hold the ball as they walk: up from the give to the chest, then carried. */
const GIVE_BALL: Point = [CATCH[0] - 0.12, CATCH[1] + 0.06];
function walkPose(t: number): Pose {
  const s = ease3(Math.min(1, (t - W0) / 0.45));
  const x = walkX(t);
  return cup(
    body({
      x: walkX(t),
      y: walkY(t),
      torso: walkLean(t),
      head: 5,
      near: footAt(walkNear, t),
      far: footAt(walkFar, t),
      arms: [10, 70, 10, 70],
    }),
    [GIVE_BALL[0] + (x + 0.32 - GIVE_BALL[0]) * s, GIVE_BALL[1] + (1.0 - GIVE_BALL[1]) * s],
  );
}

// ── The timeline ──
const T_LAND = T_TOUCH + 0.15;
const p = d.player();
p.at(0, ready)
  .hold(0.3)
  .move(T_REL - 0.235, windUp, { keys: 2 })
  // The hand is as fast as the ball when it lets go: fastest at the release.
  .move(T_REL, release, { keys: 3, ease: 'in' })
  .move(T_REL + 0.12, follow, { keys: 1, ease: 'out' })
  .move(T_TAKEOFF - 0.13, dip, { keys: 2 })
  .move(T_TAKEOFF, push, { keys: 1, ease: 'in' })
  // The flight: rising and slowing to the top, then falling faster.
  .move(T_WALL, top, { keys: 2, ease: 'out', lift: 0 })
  .move(T_TOUCH, runPose(0), { keys: 2, ease: 'in', lift: 0 });
// The run: keys along the curves, and on every foot's lift-off and landing.
const RUN_KEYS = [0.04, 0.08, 0.12, F_OFF, 0.2, 0.24, 0.28, 0.32, F_ON, 0.4, 0.44, 0.48, 0.52, 0.56, 0.6, N_ON - 0.03, N_ON, RUN - 0.045, RUN - 0.02];
for (const tau of RUN_KEYS) p.at(T_TOUCH + tau, runPose(tau));
p.at(T_CATCH, catchPose, 'out').move(W0, give, { keys: 1, ease: 'out' });
const WALK_KEYS = [0.06, 0.14, 0.22, 0.3, 0.38, 0.47, 0.56, 0.66, 0.76, 0.87, 0.97, 1.08, 1.19, 1.3, 1.4, 1.5, 1.6, 1.73, 1.86];
for (const dt of WALK_KEYS) p.at(W0 + dt, walkPose(W0 + dt));
p.loop();

// ── The ball ──
const b = d.ball('tennis');
/** Keys that keep the ball in the hand(s) from `from` to `to`. */
function ride(from: number, to: number, where: (pose: Pose, t: number) => Point, step = 0.04) {
  const n = Math.max(1, Math.round((to - from) / step));
  for (let i = 0; i <= n; i++) {
    const t = from + ((to - from) * i) / n;
    if (i === 0 && b.keys.length > 0) continue;
    b.at(t, where(p.poseAt(t), t));
  }
}
const held = (pose: Pose): Point => inHand(pose, 'near');
const carried = (pose: Pose): Point => {
  const j = jointsOf(pose);
  return [(j.nearHand[0] + j.farHand[0]) / 2 + 0.01, (j.nearHand[1] + j.farHand[1]) / 2 + 0.07];
};
ride(0, T_REL, held, 0.025);
b.fly(T_WALL, [wallX, WALL_Y]).bounce(T_BOUNCE, bounceX).fly(T_CATCH, CATCH);
ride(T_CATCH, D - 0.3, carried, 0.05);
ride(D - 0.3, D, (pose, t) => {
  const s = (t - (D - 0.3)) / 0.3;
  const a = carried(pose);
  const c = held(pose);
  return [a[0] + (c[0] - a[0]) * s, a[1] + (c[1] - a[1]) * s];
});

// Step 1 ready on the mark (the settle at the end and the start, across the
// seam), step 2 the throw and the split step, step 3 the run, the catch and
// the walk back.
d.cue(0, 0)
  .cue(0.3, 1)
  .cue(T_LAND, 2)
  .cue(W0 + 1.73, 0);
// The still: in the air as the ball hits the wall.
d.poster(T_WALL);

export default d.build();
