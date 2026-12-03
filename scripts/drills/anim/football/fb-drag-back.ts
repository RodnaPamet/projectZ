/**
 * fb-drag-back: dribble to a cone, stop the ball with the sole, drag it back
 * and turn, and push away the other way.
 *
 * The player dribbles right with small touches of the inside of the near
 * foot every other stride, the ball close in front, accelerating to 2.9
 * m/s; braking, a last soft touch lets the ball roll up slowly, the standing
 * (far) foot plants beside it with the near foot already up over it, the
 * sole lands on top of the ball and stops it, and the sole pulls it back
 * under the body, knees bent low. The ball rolls on back; the body pivots on
 * the standing foot (a turn is one segment: the facing passes through 0 and
 * the figure squeezes flat), the near foot draws back and pushes the ball
 * away the other way. The second half is the first mirrored about the
 * cones' midpoint, so the loop turns once at each cone, once with each foot
 * (facing left, the near foot is the left one: the text's "10 turns with
 * each foot").
 *
 * Distances: the cones are 5 m apart, not the text's 8 or the brief's 6, so
 * the frame is 6.8 m and the feet and the ball read on the card; the ball is
 * stopped half a metre short of each cone.
 *
 * Timing, real time: the push leaves at about 2.2 m/s, rolling slows the ball
 * by 1 m/s², two touches in stride keep it 0.35–0.45 m ahead of the hips, the
 * last one soft so it arrives under the sole at 0.4 m/s; dragged back 24 cm,
 * it rolls off back at about 1 m/s and slows to 0.35 of that by the push.
 * The hips accelerate from 0.8 to 2.9 m/s by 0.6 s and brake evenly from
 * 1 s to rest over the standing foot (sheet.ts fb-drag-back --speeds); each
 * stride is keyed at touchdown (set straight down), mid-stance and toe-off.
 *
 * Deviations from the brief: the sole lands at 2.0 s, the turn ends at
 * 2.56 s and the push away comes at 3.0 s (the brief's 2.6 s for the turn),
 * the time the near foot needs to draw back after the pivot. Dribbling
 * touches use the inside of the foot (drawn toes up, as in fb-wall-pass);
 * the text names no surface for them.
 *
 * Cues: the push-and-accelerate step at each push, the dribble step while
 * the ball runs on, the sole-and-turn step from the braking stride. The
 * poster is the drag: the sole on the ball, knees bent.
 */
import { BALL_RADIUS, forwardKinematics, type Point } from '../../../../src/lib/drills/motion';
import { ankle, footToBall, groundFoot, legTo, toeDown, type Side } from '../../ik';
import { drill, mix, type FigureTrack, type MoveOptions, type Pose } from '../../kit';

const D = 6;
const HALF = D / 2;
const R = BALL_RADIUS.football;
/** Rolling on grass slows the ball by this much, m/s². */
const DECEL = 1.0;
/** Unused here (no laces touch); the pose helper's laces foot. */
const LACES_FOOT = 3;
/** The cones; the loop's second half is the first mirrored about their midpoint. */
const A = 0;
const B = 5;
const MID = (A + B) / 2;

const d = drill({ duration: D, view: [-0.9, 5.9], surface: 'grass' });
d.prop({ kind: 'cone', x: A }).prop({ kind: 'cone', x: B });

// ── Pose building ──
type Foot =
  | { flat: number }
  | { toe: number; angle: number }
  | { air: Point; rel: number }
  | { inside: Point; rel?: number }
  | { laces: Point }
  | { sole: Point; foot?: number };
interface Look {
  torso: number;
  head: number;
  arms: [number, number, number, number];
}
const FOOT = { near: 'nearFoot', far: 'farFoot' } as const;

/** A pose facing `dir`, the pelvis at (x, y), each foot placed in world coordinates. */
function pose(dir: 1 | -1, x: number, y: number, look: Look, near: Foot, far: Foot): Pose {
  let p: Pose = {
    x,
    y,
    facing: dir,
    torso: look.torso,
    head: look.head,
    nearUpperArm: look.arms[0],
    nearForearm: look.arms[1],
    farUpperArm: look.arms[2],
    farForearm: look.arms[3],
    nearThigh: 20,
    nearShin: -20,
    nearFoot: 90,
    farThigh: 20,
    farShin: -20,
    farFoot: 90,
  };
  const place = (side: Side, f: Foot) => {
    if ('flat' in f) p = groundFoot(p, side, f.flat);
    else if ('toe' in f) p = toeDown(p, side, f.toe, f.angle);
    else if ('air' in f) p = ankle(legTo(p, side, f.air), side, f.rel);
    else if ('inside' in f) p = ankle(footToBall(p, side, 'inside', f.inside), side, f.rel ?? 108);
    // Toes down, the laces on the back of the ball: the foot nearly in line with the shin.
    else if ('laces' in f) p = footToBall({ ...p, [FOOT[side]]: LACES_FOOT }, side, 'laces', f.laces);
    else p = footToBall({ ...p, [FOOT[side]]: f.foot ?? 84 }, side, 'sole', f.sole);
  };
  place('near', near);
  place('far', far);
  return p;
}
const feet = (side: Side, mine: Foot, theirs: Foot): [Foot, Foot] =>
  side === 'near' ? [mine, theirs] : [theirs, mine];
const ankleOf = (p: Pose, side: Side) =>
  forwardKinematics(p)[side === 'near' ? 'nearAnkle' : 'farAnkle'];

/**
 * Running arms, the elbows bent: s = +1 the near arm forward and the far arm
 * back, −1 the other way; `amp` how far they swing.
 */
function arms(s: number, amp: number): [number, number, number, number] {
  const u = amp * s;
  return [u, u + 80 - 8 * s, -u, -u + 80 + 8 * s];
}

/**
 * A foot set down: a key `dt` before `t` with the foot `h` above its spot
 * (the body on its way), then straight down onto it, so it never grazes the
 * grass as it lands.
 */
function landOn(
  track: FigureTrack,
  t: number,
  to: Pose,
  side: Side,
  options: MoveOptions = {},
  dt = 0.03,
  h = 0.025,
): FigureTrack {
  const { t: t0, ease: _e, racketFront: _r, ...last } = track.keys[track.keys.length - 1]!;
  const a = ankleOf(to, side);
  let pre = mix(last, to, 1 - dt / (t - t0));
  pre = legTo({ ...pre, [FOOT[side]]: to[FOOT[side]] }, side, [a[0], a[1] + h]);
  pre = keepGrounded(pre, to, side === 'near' ? 'far' : 'near');
  return track.move(t - dt, pre, options).move(t, to, { keys: 0, ease: 'linear' });
}
/** `pose` with its `side` foot put back where `ref` has it on the ground (toe or flat), if it is. */
function keepGrounded(pose: Pose, ref: Pose, side: Side): Pose {
  const j = forwardKinematics(ref);
  const [heel, ank, toe] =
    side === 'near' ? [j.nearHeel, j.nearAnkle, j.nearToe] : [j.farHeel, j.farAnkle, j.farToe];
  const down = (q: Point) => q[1] <= 0.045;
  if (down(heel) && down(toe)) return groundFoot(pose, side, ank[0], { foot: ref[FOOT[side]] });
  if (down(toe)) return toeDown(pose, side, toe[0], pose[FOOT[side]]);
  return pose;
}
/** The foot just off its toe: the ankle lifted a little from where the toe touched. */
function justOff(p: Pose, side: Side, h = 0.02): Pose {
  const a = ankleOf(p, side);
  return legTo(p, side, [a[0], a[1] + h]);
}

// ── The ball's roll: from x0 at speed v0, slowing at DECEL ──
const rollX = (x0: number, v0: number, dir: 1 | -1, tau: number) =>
  x0 + dir * (v0 * tau - (DECEL * tau * tau) / 2);
/** The speed a roll needs to cover `dist` in `T`, slowing at DECEL. */
const rollSpeed = (dist: number, T: number) => (dist + (DECEL * T * T) / 2) / T;

/**
 * A pelvis that moves at a speed profile: v0 at t0, evenly to v1 at t1,
 * steady to t2, evenly to rest at t3, along `dir`.
 */
function profile(
  x0: number,
  dir: 1 | -1,
  t0: number,
  v0: number,
  t1: number,
  v1: number,
  t2: number,
  t3: number,
) {
  const at = (t: number) => {
    const u = Math.min(Math.max(t, t0), t3);
    let s: number;
    if (u <= t1) s = v0 * (u - t0) + ((v1 - v0) / (t1 - t0) / 2) * (u - t0) ** 2;
    else {
      s = ((v0 + v1) / 2) * (t1 - t0);
      if (u <= t2) s += v1 * (u - t1);
      else {
        s += v1 * (t2 - t1);
        const w = u - t2;
        s += v1 * w - (v1 / (t3 - t2) / 2) * w * w;
      }
    }
    return x0 + dir * s;
  };
  const speed = (t: number) =>
    t <= t1
      ? v0 + ((v1 - v0) * (t - t0)) / (t1 - t0)
      : t <= t2
        ? v1
        : Math.max(0, (v1 * (t3 - t)) / (t3 - t2));
  return { at, speed };
}
/** The steady speed that makes `profile` cover `dist`. */
function cruise(dist: number, t0: number, v0: number, t1: number, t2: number, t3: number) {
  return (dist - (v0 * (t1 - t0)) / 2) / ((t1 - t0) / 2 + (t2 - t1) + (t3 - t2) / 2);
}

// ── Running: footfalls on a pelvis profile, keyed at touchdown, mid-stance, toe-off ──

/** A footfall: the foot, when it lands, its ankle's x, and the ball it touches just before. */
interface Fall {
  side: Side;
  t: number;
  x: number;
  touch?: { t: number; ball: number; surface: 'inside' | 'sole' };
}
interface Run {
  dir: 1 | -1;
  at: (t: number) => number;
  speed: (t: number) => number;
  /** The speed at which the stride is full. */
  top: number;
  falls: Fall[];
  /** Where the eyes are: the head angle at t. */
  head: (t: number) => number;
}
const effort = (run: Pick<Run, 'speed' | 'top'>, t: number) =>
  Math.min(1, Math.max(0.3, run.speed(t) / run.top));

/** Footfalls from `first` to `last`, an odd number of steps, starting with `side`. */
function cadence(run: Omit<Run, 'falls'>, first: number, last: number, step: number, side: Side) {
  const falls: Fall[] = [];
  const n = 2 * Math.round(((last - first) / step - 1) / 2) + 1;
  for (let i = 0; i <= n; i++) {
    const t = first + ((last - first) * i) / n;
    const s: Side = i % 2 === 0 ? side : side === 'near' ? 'far' : 'near';
    falls.push({ side: s, t, x: run.at(t) + run.dir * (0.05 + 0.17 * effort(run, t)) });
  }
  return falls;
}

/** Arm phase at t: +1 when the near arm is fully forward (the far foot landing). */
function armPhase(run: Run, t: number): number {
  const f = run.falls;
  for (let i = 0; i + 1 < f.length; i++) {
    const a = f[i]!;
    const b = f[i + 1]!;
    if (t >= a.t - 1e-9 && t <= b.t + 1e-9) {
      const s0 = a.side === 'far' ? 1 : -1;
      return s0 * Math.cos((Math.PI * (t - a.t)) / (b.t - a.t));
    }
  }
  return 0;
}
function runLook(run: Run, t: number): Look {
  const k = effort(run, t);
  return { torso: 6 + 12 * k, head: run.head(t), arms: arms(armPhase(run, t), 16 + 28 * k) };
}
/** The swinging foot at three points of its swing, relative to the hips, smaller when slow. */
function swing(run: Run, t: number, phase: 'behind' | 'under' | 'ahead'): Foot {
  const k = effort(run, t);
  const [dx, y, rel] =
    phase === 'behind'
      ? [-0.34, 0.36, 62]
      : phase === 'under'
        ? [-0.08, 0.42, 72]
        : [0.2, 0.32, 96];
  return {
    air: [run.at(t) + run.dir * dx * (0.5 + 0.5 * k), 0.1 + (y - 0.1) * (0.45 + 0.55 * k)],
    rel,
  };
}
/**
 * The keys of a run, footfall by footfall: a touch of the ball just before
 * a foot lands, the touchdown (set straight down), mid-stance (the other
 * heel tucked under the hips), toe-off (the other knee driven forward).
 */
function runKeys(track: FigureTrack, run: Run, firstBehind?: Foot, lastOther?: Foot) {
  run.falls.forEach((f, i) => {
    const k = effort(run, f.t);
    if (f.touch) {
      const tc = f.touch.t;
      const contact = pose(
        run.dir,
        run.at(tc),
        0.8 + 0.02 * k,
        { ...runLook(run, tc), head: 30 },
        ...feet(
          f.side,
          f.touch.surface === 'inside' ? { inside: [f.touch.ball, R], rel: 106 } : { sole: [f.touch.ball, R] },
          swing(run, tc, 'behind'),
        ),
      );
      track.move(tc, contact, { keys: 0, ease: 'linear' });
    }
    const behind =
      i === 0 && firstBehind
        ? firstBehind
        : i === run.falls.length - 1 && lastOther
          ? lastOther
          : swing(run, f.t, 'behind');
    const td = pose(
      run.dir,
      run.at(f.t),
      0.8 + 0.02 * k,
      runLook(run, f.t),
      ...feet(f.side, { flat: f.x }, behind),
    );
    landOn(track, f.t, td, f.side, { keys: i === 0 ? 2 : 0, ease: 'linear' });
    const next = run.falls[i + 1];
    if (!next) return;
    const T = next.t - f.t;
    if (i === 0 && firstBehind && !('air' in firstBehind)) {
      // The push-off foot leaves the grass straight up before it swings through.
      const tl = f.t + 0.06 * T;
      const o: Side = f.side === 'near' ? 'far' : 'near';
      const lifted = justOff(
        pose(run.dir, run.at(tl), 0.8 + 0.02 * k, runLook(run, tl), ...feet(f.side, { flat: f.x }, firstBehind)),
        o,
        0.025,
      );
      track.move(tl, lifted, { keys: 0, ease: 'linear' });
    }
    const tm = f.t + 0.25 * T;
    track.move(
      tm,
      pose(
        run.dir,
        run.at(tm),
        0.785 + 0.01 * k,
        runLook(run, tm),
        ...feet(f.side, { flat: f.x }, swing(run, tm, 'under')),
      ),
      { keys: 0, ease: 'linear' },
    );
    const tt = f.t + 0.52 * T;
    const off = pose(
      run.dir,
      run.at(tt),
      0.815 + 0.025 * effort(run, tt),
      runLook(run, tt),
      ...feet(f.side, { toe: f.x + run.dir * 0.17, angle: 50 }, swing(run, tt, 'ahead')),
    );
    track.move(tt, justOff(off, f.side, 0.035), { keys: 0, ease: 'linear' });
  });
}

// ── The pass: the partner's foot at t = 0, rolling to the player ──

// ═══ The plan: the first half, from the push away from the left cone to
// the push away from the right cone (its mirror) ═══
/** Half a metre short of the right cone the sole stops the ball; the standing foot beside it. */
const STOP = B - 0.5;
const PIVOT = STOP - 0.2;
/** Dragged back under the body, then rolling on back to where it is pushed away. */
const DRAGGED = STOP - 0.24;
const PUSHED = PIVOT - 0.3;
/** t = 0 is the mirror of the push at HALF. */
const FAR0 = 2 * MID - PIVOT;
const BALL0 = 2 * MID - PUSHED;
const X0 = FAR0 + 0.05;
const T_PLANT = 1.78;
const T_SOLE = 1.98;
const T_DRAG = 2.24;
const T_OFF = 2.32;
const T_TURNED = 2.56;
const T_COCK = 2.78;
/** The ball arrives under the sole slowly, after a softer last touch. */
const V_STOP = 0.4;

const run: Run = (() => {
  const t1 = 0.6;
  const t2 = 1.0;
  const tEnd = T_PLANT + 0.16;
  const v = cruise(PIVOT - 0.02 - X0, 0, 0.8, t1, t2, tEnd);
  const prof = profile(X0, 1, 0, 0.8, t1, v, t2, tEnd);
  const base = { dir: 1 as const, at: prof.at, speed: prof.speed, top: 2.6, head: () => 20 };
  const falls = cadence(base, 0.12, T_PLANT, 0.26, 'near');
  const n = falls.length - 1;
  falls[0]!.x = BALL0 - 0.12;
  falls[n]!.x = PIVOT;
  // Touches with the inside of the near foot in stride, every other step,
  // the ball kept close; the last one softer, so it rolls up to the stop slowly.
  for (let i = 2; i < n; i += 2) {
    const f = falls[i]!;
    const t = f.t - 0.06;
    const ball = prof.at(t) + 0.4;
    if (ball > STOP - 0.1) break;
    f.touch = { t, ball, surface: 'inside' };
    f.x = ball - 0.16 + 0.05;
  }
  const head = (t: number) => (t < 0.15 ? 28 : 22);
  return { ...base, falls, head };
})();
const touches = run.falls.filter((f) => f.touch).map((f) => f.touch!);

// ═══ The player ═══
const p = d.player();
// t = 0: the push away, the standing (far) foot planted where the body
// turned; the inside of the near foot on the ball.
const push = pose(
  1,
  X0,
  0.79,
  { torso: 16, head: 28, arms: [-26, 20, 36, 96] },
  { inside: [BALL0, R], rel: 108 },
  { flat: FAR0 },
);
p.at(0, push);
// At the plant the near foot is already up in front, over the ball.
runKeys(p, run, { toe: FAR0 + 0.17, angle: 58 }, { air: [STOP - 0.26, 0.24], rel: 96 });
// The sole lands on top of the ball and stops it, knees bending.
const LOW: Look = { torso: 14, head: 30, arms: [-30, 10, 44, 92] };
const sole = pose(1, PIVOT + 0.02, 0.78, LOW, { sole: [STOP, R] }, { flat: PIVOT });
p.move(T_SOLE, sole, { keys: 1, ease: 'out', clear: 0.04 });
// The drag: the sole rolls the ball back under the body, knees bent low.
const drag = pose(1, PIVOT - 0.02, 0.75, { ...LOW, torso: 18, head: 32 }, { sole: [DRAGGED, R], foot: 64 }, { flat: PIVOT });
p.move(T_DRAG, drag, { keys: 1, ease: 'in' });
// Off the ball: the foot lifts clear as the ball rolls on back.
const off = pose(
  1,
  PIVOT - 0.03,
  0.76,
  { torso: 16, head: 28, arms: [-20, 24, 36, 86] },
  { air: [DRAGGED - 0.12, 0.3], rel: 96 },
  { flat: PIVOT },
);
p.move(T_OFF, off, { keys: 0, ease: 'out' });
// The turn: a pivot on the standing foot, the facing passing through 0.
const turned = pose(
  -1,
  2 * PIVOT - off.x,
  0.77,
  { torso: 14, head: 28, arms: [-24, 30, 40, 92] },
  { air: [2 * PIVOT - off.x + 0.12, 0.26], rel: 100 },
  { flat: PIVOT },
);
p.move(T_TURNED, turned, { keys: 0, ease: 'inOut' });
// The near foot draws back and pushes the ball away the other way: the
// mirror of t = 0.
const end: Pose = { ...push, x: 2 * MID - push.x, facing: -1 };
const cock = pose(
  -1,
  2 * PIVOT - off.x - 0.02,
  0.78,
  { torso: 16, head: 30, arms: [-28, 16, 38, 96] },
  { air: [PIVOT + 0.24, 0.2], rel: 104 },
  { flat: PIVOT },
);
p.move(T_COCK, cock, { keys: 0, ease: 'inOut' });
p.move(HALF, end, { keys: 1, ease: 'in', clear: 0.03 });

// ═══ The ball, first half ═══
const b = d.ball('football');
b.at(0, [BALL0, R]);
{
  let t0 = 0;
  let x0 = BALL0;
  for (const c of touches) {
    const v0 = rollSpeed(c.ball - x0, c.t - t0);
    b.roll(c.t, c.ball, { slowTo: (v0 - DECEL * (c.t - t0)) / v0 });
    t0 = c.t;
    x0 = c.ball;
  }
  // The last touch sends it on softly; it arrives under the sole at V_STOP.
  const T = T_SOLE - t0;
  const v0 = (2 * (STOP - x0)) / T - V_STOP;
  b.roll(T_SOLE, STOP, { slowTo: V_STOP / v0 });
}
b.roll(T_DRAG, DRAGGED, { ease: 'in' })
  .roll(HALF, PUSHED, { slowTo: 0.35 });

// ═══ The second half: the first mirrored about the cones' midpoint ═══
{
  const n = p.keys.length;
  for (const k of p.keys.slice(1, n)) {
    const { t, ease, ...rest } = k;
    p.at(t + HALF, { ...rest, x: 2 * MID - rest.x, facing: -rest.facing as 1 | -1 }, ease);
  }
  const m = b.keys.length;
  for (let j = 1; j < m; j++) {
    const k = b.keys[j]!;
    b.at(k.t + HALF, [2 * MID - k.x, k.y], b.keys[j - 1]!.ease);
  }
}

d.cue(0, 2).cue(0.7, 0).cue(T_SOLE - 0.3, 1).cue(HALF, 2).cue(HALF + 0.7, 0).cue(HALF + T_SOLE - 0.3, 1);
d.poster(T_DRAG - 0.1);

export default d.build();
