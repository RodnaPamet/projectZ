/**
 * fb-running-with-ball: push the ball long with the laces and sprint onto it.
 *
 * Out of the turn at the left cone the player takes two strides with the
 * ball at the feet, then pushes it long in stride with the laces of the near
 * foot, toes pointed down (the foot goes on forward off the grass and comes
 * down to land: the touch is inside the running stride). The ball runs
 * about a metre ahead while the player sprints after it, head up; catching
 * it near the far cone, a tap of the sole on top takes its pace off, the
 * ball rolls on round the cone and the player plants beyond it, pivots (a
 * turn is one segment: the facing passes through 0), draws the leg back and
 * pushes it away the other way. The second half is the first mirrored about
 * the cones' midpoint, so the loop runs there and back, turning at each cone
 * (facing left, the near foot is the left one: the text has the other foot
 * on every second run).
 *
 * Distances: the cones are 6.5 m apart, not the text's 20 or the brief's
 * 12: the view is 9 m (the framing rule) and each turn needs a metre beyond
 * its cone. So the sprint is short and the ball runs about 1 m ahead of the
 * hips, where 20 m would let it run several metres ahead.
 *
 * The run, slowed 1.3×: the hips leave the turn at 0.6 m/s, accelerate to
 * 3.3 m/s (4.3 m/s real) by 1.35 s, hold it, and brake evenly to rest over
 * the planted foot; the stride grows and shrinks with the speed at a steady
 * cadence (a step every 0.3 s), each step keyed at touchdown (set straight
 * down), mid-stance and toe-off, the arms swinging against the legs; at
 * full speed the hips ride higher and the knee drives higher, so it reads
 * as a sprint rather than a crouched jog. The
 * ball: the push leaves at 3.7 m/s (4.8 m/s real), faster than the runner,
 * and slows on the grass at 1.4 m/s² real; the sole takes it down to about
 * 2 m/s and it comes to rest in x round the cone (moving across the
 * picture there). Check it with `sheet.ts fb-running-with-ball --speeds`.
 *
 * Deviations from the brief: one long push in stride per length (the 6.5 m
 * do not hold two) and one tap of the sole instead of two short touches;
 * the turns come at 3.4–3.7 s and 7.4–7.7 s and the pushes away at 4 s and
 * 0 s as briefed. Running round the cone, the player passes the cone in x
 * (in depth they are beside each other).
 *
 * The long roll after each push is written as straight pieces 0.2 s apart
 * (the kit's roll writes 0.1 s, which would not fit the 32 KB).
 */
import { BALL_RADIUS, forwardKinematics, type Point } from '../../../../src/lib/drills/motion';
import { ankle, footToBall, groundFoot, legTo, toeDown, type Side } from '../../ik';
import { drill, mix, type FigureTrack, type MoveOptions, type Pose } from '../../kit';

const D = 8;
const HALF = D / 2;
/** Slow motion: loop seconds per real second. */
const SLOW = 1.3;
const R = BALL_RADIUS.football;
/** Rolling on grass slows the ball by 1.4 m/s² real; in loop time, / SLOW². */
const DECEL = 1.4 / (SLOW * SLOW);
/** The foot at a laces touch: toes down, nearly in line with the shin. */
const LACES_FOOT = 3;
/** The cones; the loop's second half is the first mirrored about their midpoint. */
const A = 0;
const B = 6.5;
const MID = (A + B) / 2;

const d = drill({ duration: D, view: [-1.25, 7.75], surface: 'grass', slow: SLOW });
d.prop({ kind: 'cone', x: A }).prop({ kind: 'cone', x: B });

// ── Pose building ──
type Foot =
  | { flat: number }
  | { toe: number; angle: number }
  | { air: Point; rel: number }
  | { inside: Point; rel?: number }
  | { laces: Point }
  | { sole: Point };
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
    else p = footToBall({ ...p, [FOOT[side]]: 84 }, side, 'sole', f.sole);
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
  touch?: { t: number; ball: number; surface: 'laces' | 'sole' };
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
  return { torso: 7 + 15 * k, head: run.head(t), arms: arms(armPhase(run, t), 16 + 30 * k) };
}
/** The swinging foot at three points of its swing, relative to the hips, smaller when slow. */
function swing(run: Run, t: number, phase: 'behind' | 'under' | 'ahead'): Foot {
  const k = effort(run, t);
  const [dx, y, rel] =
    phase === 'behind'
      ? [-0.34, 0.36, 62]
      : phase === 'under'
        ? [-0.06, 0.48, 70]
        : [0.25, 0.42, 92];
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
function runKeys(track: FigureTrack, run: Run, firstBehind?: Foot) {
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
          f.touch.surface === 'laces' ? { laces: [f.touch.ball, R] } : { sole: [f.touch.ball, R] },
          swing(run, tc, 'behind'),
        ),
      );
      track.move(tc, contact, { keys: 0, ease: 'linear' });
      if (f.touch.surface === 'laces') {
        // Through the ball: the foot goes on forward and up off the grass
        // before it comes down to land.
        const tf = tc + 0.45 * (f.t - tc);
        const a = ankleOf(contact, f.side);
        track.move(
          tf,
          pose(
            run.dir,
            run.at(tf),
            0.8 + 0.02 * k,
            { ...runLook(run, tf), head: 26 },
            ...feet(f.side, { air: [a[0] + run.dir * 0.12, a[1] + 0.03], rel: 70 }, swing(run, tf, 'behind')),
          ),
          { keys: 0, ease: 'linear' },
        );
      }
    }
    const behind = i === 0 && firstBehind ? firstBehind : swing(run, f.t, 'behind');
    const td = pose(
      run.dir,
      run.at(f.t),
      0.8 + 0.045 * k,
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
        0.785 + 0.04 * k,
        runLook(run, tm),
        ...feet(f.side, { flat: f.x }, swing(run, tm, 'under')),
      ),
      { keys: 0, ease: 'linear' },
    );
    const tt = f.t + 0.52 * T;
    const off = pose(
      run.dir,
      run.at(tt),
      0.815 + 0.055 * effort(run, tt),
      runLook(run, tt),
      ...feet(f.side, { toe: f.x + run.dir * 0.17, angle: 50 }, swing(run, tt, 'ahead')),
    );
    track.move(tt, justOff(off, f.side, 0.035), { keys: 0, ease: 'linear' });
  });
}

// ── The pass: the partner's foot at t = 0, rolling to the player ──

// ═══ The plan: the first half, from the long push away from the left cone
// to the long push away from the right cone (its mirror) ═══
/** Beyond the right cone: the far foot planted to turn, and the ball's x at rest round it. */
const TURN_B = B + 0.62;
const BALL_B = B + 0.38;
/** t = 0 is the mirror of the push at HALF: the far foot, the ball, the hips. */
const FAR0 = 2 * MID - TURN_B;
const BALL0 = 2 * MID - BALL_B;
const X0 = FAR0 + 0.12;
const P_APEX = TURN_B - 0.04;
const T_APEX = 3.42;
const T_TURNED = 3.66;
const T_COCK = 3.84;

/** The long push leaves at V_PUSH (loop time): faster than the runner, so the ball runs ahead. */
const V_PUSH = 3.7;
const run: Run = (() => {
  const t1 = 1.35;
  const t2 = 2.35;
  const v = cruise(P_APEX - X0, 0, 0.6, t1, t2, T_APEX);
  const prof = profile(X0, 1, 0, 0.6, t1, v, t2, T_APEX);
  const base = { dir: 1 as const, at: prof.at, speed: prof.speed, top: 3.6, head: () => 4 };
  const falls = cadence(base, 0.16, T_APEX - 0.26, 0.28, 'near');
  const n = falls.length - 1;
  falls[0]!.x = BALL0 + 0.04;
  falls[n]!.x = TURN_B;
  // Two strides out of the turn with the ball at the feet, then the long
  // push in stride (laces, toes down) at the next near footfall...
  const pushAt = falls[2]!;
  const tPush = pushAt.t - 0.1;
  const bPush = prof.at(tPush) + 0.36;
  pushAt.touch = { t: tPush, ball: bPush, surface: 'laces' };
  pushAt.x = bPush + 0.02;
  // ...and the sprint after it: the tap of the sole that takes its pace off
  // comes at the near footfall where the runner has caught up with it.
  const ballAt = (t: number) => bPush + V_PUSH * (t - tPush) - (DECEL * (t - tPush) ** 2) / 2;
  // (the last near footfall before the cone)
  let tap = 4;
  for (let i = 4; i < n; i += 2) if (ballAt(falls[i]!.t - 0.06) < B - 0.4) tap = i;
  const tapAt = falls[tap]!;
  const tTap = tapAt.t - 0.06;
  tapAt.touch = { t: tTap, ball: ballAt(tTap), surface: 'sole' };
  tapAt.x = ballAt(tTap) - 0.16;
  const touchTimes = [tPush, tTap];
  // Eyes on the ball at a touch, up while it rolls.
  const head = (t: number) => {
    const near = Math.min(t, ...touchTimes.map((c) => Math.abs(t - c)), T_APEX - t + 0.2);
    return 4 + 24 * Math.max(0, 1 - near / 0.22);
  };
  return { ...base, falls, head };
})();
const touches = run.falls.filter((f) => f.touch).map((f) => f.touch!);

// ═══ The player ═══
const p = d.player();
// t = 0: the long push, the standing (far) foot planted where the body
// turned round the left cone; the laces of the near foot on the ball, toes down.
const push = pose(
  1,
  X0,
  0.81,
  { torso: 18, head: 30, arms: [-30, 30, 40, 104] },
  { laces: [BALL0, R] },
  { flat: FAR0 },
);
p.at(0, push);
runKeys(p, run, { toe: FAR0 + 0.17, angle: 56 });
// Over the planted far foot beyond the cone, the near foot off the ground.
const apex = pose(
  1,
  P_APEX,
  0.79,
  { torso: 8, head: 24, arms: [-20, 40, 34, 90] },
  { air: [P_APEX - 0.12, 0.22], rel: 112 },
  { flat: TURN_B },
);
p.move(T_APEX, apex, { keys: 0, ease: 'out' });
// The pivot: a turn is one segment, the facing passing through 0.
const turned = pose(
  -1,
  2 * TURN_B - P_APEX,
  0.79,
  { torso: 10, head: 26, arms: [-24, 36, 36, 92] },
  { air: [2 * TURN_B - P_APEX + 0.14, 0.24], rel: 100 },
  { flat: TURN_B },
);
p.move(T_TURNED, turned, { keys: 0, ease: 'inOut' });
// The near leg draws back, the heel high, and swings through the ball: the
// mirror of t = 0.
const end: Pose = { ...push, x: 2 * MID - push.x, facing: -1 };
const cock = pose(
  -1,
  2 * TURN_B - P_APEX - 0.04,
  0.8,
  { torso: 14, head: 30, arms: [-28, 30, 40, 100] },
  { air: [TURN_B + 0.42, 0.32], rel: 44 },
  { flat: TURN_B },
);
p.move(T_COCK, cock, { keys: 0, ease: 'out' });
p.move(HALF, end, { keys: 1, ease: 'in', clear: 0.03 });

// ═══ The ball, first half ═══
const b = d.ball('football');
b.at(0, [BALL0, R]);
{
  let t0 = 0;
  let x0 = BALL0;
  for (const c of touches) {
    // Out of the turn the ball is kept at the feet (a short, steady roll);
    // after the long push it slows on the grass.
    if (t0 === 0) b.roll(c.t, c.ball);
    else {
      // Slowing evenly, written as straight pieces 0.2 s apart (the kit's
      // roll uses 0.1 s; the long roll would not fit the 32 KB).
      const T = c.t - t0;
      const v0 = rollSpeed(c.ball - x0, T);
      const pieces = Math.max(2, Math.round(T / 0.2));
      for (let i = 1; i <= pieces; i++) {
        const tau = (T * i) / pieces;
        b.at(t0 + tau, [i === pieces ? c.ball : x0 + v0 * tau - (DECEL * tau * tau) / 2, R]);
      }
    }
    t0 = c.t;
    x0 = c.ball;
  }
}
b.roll(T_APEX, BALL_B, { slowTo: 0 }).hold(HALF);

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

// Step 2 (push and sprint) from each turn, step 3 (slow down and turn)
// from just before the tap of the sole.
const T_TAP = touches[1]!.t;
d.cue(0, 1).cue(T_TAP - 0.3, 2).cue(HALF, 1).cue(HALF + T_TAP - 0.3, 2);
// The still: in full stride after the long push, the ball a metre ahead, head up.
d.poster(1.48);

export default d.build();
