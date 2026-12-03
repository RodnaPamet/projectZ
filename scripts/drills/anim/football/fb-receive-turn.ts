/**
 * fb-receive-turn: receive on the half-turn and turn away with the first touch.
 *
 * The partner (lavender, right-footed: the far foot passes) stands on the
 * right facing left and plays the ball along the ground to the player, who
 * waits facing the partner, on the balls of the feet, with a cone behind.
 * As the ball comes the near foot drops back beside the far one (so the
 * ball's path in front of the feet is clear), the weight goes onto the far
 * foot and the near heel lifts; the player turns on the far foot as the ball reaches the feet (a
 * turn is one segment: the facing passes through 0, the body side-on, as
 * the ball runs across in front of the feet), and the back foot (drawn in
 * front after the turn) swings through behind the ball and carries it on,
 * away from the passer: the turn and the touch are one movement. The player
 * accelerates after it, touches it on in stride, takes it past the cone,
 * plants beyond it, turns back on that foot and passes first time with the
 * inside of the foot; the partner meets the pass, gives with it, steps in
 * and passes again, while the player jogs back to the spot.
 *
 * Distances: the partner is 4.35 m from the player (the text's 10 m, the
 * brief's 8) and the cone 3.25 m behind the player (the text's 5, the
 * brief's 4), so the view is 9.85 m with two figures. The pass is gentle
 * for the drawn distance (3.3 m/s, arriving at 2 m/s) so that it takes as
 * long as a firm pass over 10 m, the time the player has to open up.
 *
 * The ball: rolling slows it by 0.8 m/s²; each touch is from behind, so it
 * only ever speeds the ball up (the first touch from 1.9 to 2.1 m/s, then
 * to the player's pace); round the cone its x comes to rest quickly, since
 * it is curving across the picture there, not stopping; the return pass
 * leaves at 5 m/s and reaches the partner at 3.6 m/s.
 *
 * Deviations from the brief: mirrored, with the partner on the right facing
 * left like the other partner drills, so the player turns to the left; the
 * pass is struck at 0 s and the turn comes at 1.4–1.75 s as the ball
 * arrives (the brief's 1.0–1.3 s, a pass over the compressed distance
 * would be too quick to read); the run round the cone is one pivot beyond
 * it, the pass back first time at 4.3 s; the loop is 8 s as briefed.
 *
 * Timing (sheet.ts fb-receive-turn --speeds): the back foot is fastest at
 * the first touch; the pace builds over three strides and brakes into the
 * plant beyond the cone; the passing foot accelerates into the ball.
 */
import { BALL_RADIUS, forwardKinematics, type Point } from '../../../../src/lib/drills/motion';
import { ankle, footToBall, groundFoot, legTo, swapSides, toeDown, type Side } from '../../ik';
import { drill, mix, type FigureTrack, type MoveOptions, type Pose } from '../../kit';
import { passContact, passFollow, passPlant } from '../../poses';

const D = 8;
const R = BALL_RADIUS.football;
/** Rolling on grass slows the ball by this much, m/s². */
const DECEL = 0.8;
const CONE = 0;
/** The player's ready spot (pelvis), facing the partner. */
const START = 3.25;
/** The far foot the player pivots on through the turn. */
const PIVOT = 3.18;
/** The partner's pelvis at the pass. */
const PARTNER = 7.6;

const d = drill({ duration: D, view: [-1.45, 8.4], surface: 'grass' });
d.prop({ kind: 'cone', x: CONE });

// ── Pose building ──
type Foot =
  | { flat: number }
  | { toe: number; angle: number }
  | { air: Point; rel: number }
  | { inside: Point; rel?: number };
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
    else p = ankle(footToBall(p, side, 'inside', f.inside), side, f.rel ?? 108);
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
  touch?: { t: number; ball: number };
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
        ...feet(f.side, { inside: [f.touch.ball, R], rel: 104 }, swing(run, tc, 'behind')),
      );
      track.move(tc, contact, { keys: 0, ease: 'linear' });
    }
    const behind = i === 0 && firstBehind ? firstBehind : swing(run, f.t, 'behind');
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
const partnerPass = swapSides(passContact(PARTNER, { facing: -1 }));
const PASS_X = forwardKinematics(partnerPass).farAnkle[0] - 0.16;
/** The ball reaches the pivot foot at T_X, at V_X. */
const V_X = 2.0;
const T_X = (-V_X + Math.sqrt(V_X * V_X + 2 * DECEL * (PASS_X - PIVOT))) / DECEL;
const V_PASS = V_X + DECEL * T_X;
const passAt = (t: number) => rollX(PASS_X, V_PASS, -1, t);

// ── The turn and the first touch ──
/** The turn: the facing passes through 0, the body side-on, as the ball reaches the feet. */
const T_OPEN = T_X - 0.16;
const T_TURNED = T_X + 0.16;
/** The first touch: the back foot swings through behind the ball and carries it on. */
const T_TOUCH = T_TURNED + 0.12;
const B_TOUCH = passAt(T_TOUCH);
const P_TOUCH = PIVOT - 0.2;

// ── The dribble to the cone ──
/** Beyond the cone: the far foot the player turns on, the hips stopping by it. */
const TURN_FOOT = -0.62;
const HIPS_TURN = -0.56;
/** Where the ball's x comes to rest round the cone (it is moving across the picture there). */
const BALL_TURN = -0.46;
const T_APEX = 3.8;
const go: Run = (() => {
  const t1 = T_TOUCH + 0.5;
  const t2 = T_APEX - 1.05;
  const v = cruise(P_TOUCH - HIPS_TURN, T_TOUCH, 0.8, t1, t2, T_APEX);
  const prof = profile(P_TOUCH, -1, T_TOUCH, 0.8, t1, v, t2, T_APEX);
  const run = { dir: -1 as const, at: prof.at, speed: prof.speed, top: 2.8, head: () => 16 };
  const falls = cadence(run, T_TOUCH + 0.1, T_APEX - 0.3, 0.27, 'near');
  const n = falls.length - 1;
  falls[0]!.x = B_TOUCH + 0.1;
  falls[n]!.x = TURN_FOOT;
  // Two more touches with the near foot in stride, just before it lands:
  // one on the way, one at the cone that sends the ball round it.
  for (const i of [2, n - 1]) {
    const f = falls[i]!;
    const t = f.t - 0.06;
    const ball = prof.at(t) - 0.36;
    f.touch = { t, ball };
    f.x = ball + 0.16 - 0.05;
  }
  return { ...run, falls };
})();
const touches = go.falls.filter((f) => f.touch).map((f) => f.touch!);

// ── The pass back ──
const T_BACK = T_APEX + 0.26;
const T_PASS = T_BACK + 0.24;
/** The return pass leaves at this speed and slows on the grass to the partner. */
const V_RETURN = 5;
/** The partner meets it in front, and gives back with it to rest where the next pass starts. */
const MEET = PASS_X - 0.18;
const T_MEET =
  T_PASS + (V_RETURN - Math.sqrt(V_RETURN ** 2 - 2 * DECEL * (MEET - BALL_TURN))) / DECEL;
const V_MEET = V_RETURN - DECEL * (T_MEET - T_PASS);
const T_STILL = T_MEET + (2 * (PASS_X - MEET)) / V_MEET;


// ═══ The player ═══
const p = d.player();

// Ready, facing the partner: knees bent, on the balls of the feet.
const READY: Look = { torso: 14, head: 10, arms: [18, 92, 14, 90] };
const ready = pose(1, START, 0.8, READY, { toe: PIVOT + 0.36, angle: 74 }, { flat: PIVOT });
p.at(0, ready);
p.move(0.75, { ...ready, head: 14 }, { keys: 1 });

// Opening: the near foot drops back beside the far one, onto its toe, so
// the ball has a clear path in front of the feet, and the weight settles
// onto the far foot...
const settle = pose(
  1,
  PIVOT + 0.04,
  0.79,
  { torso: 12, head: 18, arms: [10, 80, 20, 92] },
  { toe: PIVOT + 0.12, angle: 56 },
  { flat: PIVOT },
);
p.move(T_OPEN - 0.3, settle, { keys: 2, lift: 0.04 });
// ...the near heel high, the arms opening: the ball runs across in front
// of the feet (it passes beside the player, nearer the camera).
const open = justOff(
  pose(
    1,
    PIVOT + 0.06,
    0.79,
    { torso: 11, head: 24, arms: [-6, 60, 34, 96] },
    { toe: PIVOT + 0.11, angle: 46 },
    { flat: PIVOT },
  ),
  'near',
  0.035,
);
p.move(T_OPEN, open, { keys: 1, ease: 'in', lift: 0.03 });
// The turn on the far foot: one segment, the facing passing through 0 as
// the ball reaches the feet; the near (back) foot comes off the grass and
// round behind the ball.
const turned = pose(
  -1,
  PIVOT - 0.06,
  0.79,
  { torso: 12, head: 26, arms: [-24, 40, 38, 100] },
  { air: [passAt(T_TURNED) + 0.22, 0.15], rel: 104 },
  { flat: PIVOT },
);
p.move(T_TURNED, turned, { keys: 0, ease: 'linear' });
// The first touch: the inside of the near (back) foot on the ball, carrying
// it on, away from the passer; the far heel rising.
const touch = pose(
  -1,
  P_TOUCH,
  0.8,
  { torso: 14, head: 28, arms: [-30, 34, 44, 104] },
  { inside: [B_TOUCH, R], rel: 106 },
  { toe: PIVOT - 0.17, angle: 72 },
);
p.move(T_TOUCH, touch, { keys: 2, ease: 'linear' });

// The run to the cone, touching the ball on twice.
runKeys(p, go, { toe: PIVOT - 0.17, angle: 52 });

// Over the planted far foot beyond the cone, the near foot off the ground.
const apex = pose(
  -1,
  HIPS_TURN,
  0.79,
  { torso: 8, head: 26, arms: [-20, 40, 34, 90] },
  { air: [HIPS_TURN + 0.1, 0.21], rel: 116 },
  { flat: TURN_FOOT },
);
p.move(T_APEX, apex, { keys: 0, ease: 'out' });
// The turn back: a pivot on the far foot, the facing through 0; the near
// leg draws back to pass.
const back = passPlant(2 * TURN_FOOT - HIPS_TURN, { far: TURN_FOOT });
p.move(T_BACK, back, { keys: 0, ease: 'inOut' });
const pass = passContact(-0.66, { ball: [BALL_TURN, R], far: TURN_FOOT });
p.move(T_PASS, pass, { keys: 2, ease: 'in' });
const follow = passFollow(-0.6, { far: TURN_FOOT });
p.move(T_PASS + 0.24, follow, { keys: 2, ease: 'out' });
// ── The jog back to the spot, facing the partner ──
const P_FOLLOW = follow.x;
const T_JOG = T_PASS + 0.36;
const T_HOME = 6.95;
const home: Run = (() => {
  const t1 = T_JOG + 0.45;
  const t2 = T_HOME - 0.75;
  const v = cruise(START - P_FOLLOW, T_PASS + 0.24, 0.4, t1, t2, T_HOME);
  const prof = profile(P_FOLLOW, 1, T_PASS + 0.24, 0.4, t1, v, t2, T_HOME);
  const run = { dir: 1 as const, at: prof.at, speed: prof.speed, top: 2.8, head: () => 8 };
  const falls = cadence(run, T_JOG, T_HOME - 0.16, 0.31, 'near');
  falls[falls.length - 1]!.x = PIVOT;
  return { ...run, falls };
})();
runKeys(p, home, { toe: TURN_FOOT + 0.17, angle: 56 });
// The near foot steps up beside it, onto its toe: the ready stance again.
landOn(p, T_HOME + 0.15, { ...ready, head: 8 }, 'near', { keys: 2, lift: 0.04 });
p.loop({ keys: 1 });

// ═══ The partner (lavender): right-footed, facing left ═══
// The standing (near, left) foot stays where it passes from; the right foot
// passes, follows through, comes down behind, meets the return pass and
// gives with it, steps back and swings through again at the loop's end.
const STAND = forwardKinematics(partnerPass).nearAnkle[0];
/** Waiting, the partner stands BACK metres behind the pass spot, and steps in to pass. */
const BACK = 0.22;
const BACK_FOOT = STAND + 0.27 + BACK;
const q = d.partner();
const P_LOOK: Look = { torso: 12, head: 8, arms: [-14, 50, 26, 84] };
const pFollow = swapSides(passFollow(PARTNER - 0.06, { facing: -1, far: STAND }));
const pDown = pose(-1, PARTNER + 0.14, 0.845, P_LOOK, { flat: STAND }, { flat: BACK_FOOT });
const pReady = pose(-1, PARTNER + BACK + 0.04, 0.84, P_LOOK, { flat: STAND + BACK }, { flat: BACK_FOOT });
const pPrep = pose(
  -1,
  PARTNER + BACK,
  0.84,
  { ...P_LOOK, head: 22 },
  { flat: STAND + BACK },
  { air: [MEET + 0.32, 0.16], rel: 104 },
);
const pMeet = pose(
  -1,
  PARTNER + BACK - 0.03,
  0.84,
  { torso: 13, head: 26, arms: [-20, 40, 30, 88] },
  { flat: STAND + BACK },
  { inside: [MEET, R], rel: 106 },
);
const pStill = pose(
  -1,
  PARTNER + BACK + 0.02,
  0.845,
  { torso: 11, head: 26, arms: [-10, 50, 26, 86] },
  { flat: STAND + BACK },
  { inside: [PASS_X, R], rel: 106 },
);
const pSet = pose(-1, PARTNER + BACK + 0.04, 0.845, { ...P_LOOK, head: 24 }, { flat: STAND + BACK }, { flat: BACK_FOOT });
const pIn = pose(-1, PARTNER + 0.12, 0.845, { ...P_LOOK, head: 26 }, { flat: STAND }, { flat: BACK_FOOT });
const pBack = swapSides(passPlant(PARTNER + 0.02, { facing: -1, far: STAND }));
q.at(0, partnerPass).move(0.26, pFollow, { keys: 1, ease: 'out' });
landOn(q, 0.75, pDown, 'far', { keys: 1, lift: 0.05 })
  .move(1.2, pReady, { keys: 3, lift: 0.04 })
  .move(T_MEET - 0.9, { ...pReady, head: 4 }, { keys: 0 })
  .move(T_MEET - 0.3, pPrep, { keys: 2, lift: 0.04 })
  .move(T_MEET, pMeet, { keys: 1, ease: 'linear' })
  .move(T_STILL, pStill, { keys: 1, ease: 'out' })
  .move(T_STILL + 0.45, pSet, { keys: 2, lift: 0.04 })
  .move(D - 0.95, pIn, { keys: 2, lift: 0.04 })
  .move(D - 0.42, pBack, { keys: 2, lift: 0.04 })
  .loop({ keys: 2, ease: 'in', clear: 0.03 });

// ═══ The ball ═══
const b = d.ball('football');
b.at(0, [PASS_X, R]).roll(T_TOUCH, B_TOUCH, { slowTo: (V_PASS - DECEL * T_TOUCH) / V_PASS });
{
  let t0 = T_TOUCH;
  let x0 = B_TOUCH;
  for (const c of touches) {
    const v0 = rollSpeed(x0 - c.ball, c.t - t0);
    b.roll(c.t, c.ball, { slowTo: (v0 - DECEL * (c.t - t0)) / v0 });
    t0 = c.t;
    x0 = c.ball;
  }
}
b.roll(T_APEX, BALL_TURN, { slowTo: 0 })
  .hold(T_PASS)
  .roll(T_MEET, MEET, { slowTo: V_MEET / V_RETURN })
  .roll(T_STILL, PASS_X, { slowTo: 0 })
  .hold(D);

// Step 1 the set-up while the pass is struck; step 2 the opening and the
// first touch; step 3 the dribble round the cone and the pass back; step 1
// again as the player jogs back to the spot.
d.cue(0, 0)
  .cue(T_OPEN - 0.5, 1)
  .cue(T_TOUCH + 0.15, 2)
  .cue(T_PASS + 0.4, 0);
// The still: just turned away from the passer, the back foot on the ball.
d.poster(T_TOUCH);

export default d.build();
