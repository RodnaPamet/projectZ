/**
 * DRILL ANIMATIONS: THE playerz-figure/1 RUNTIME (owner 2026-12-03).
 *
 * «Тренировка» in Профил lists drills, and every drill has a short looping
 * animation of a pictogram athlete seen from the side. docs/drills.md is the
 * contract; this file is its executable half: the types, the rig, forward
 * kinematics, the sampler and the validator. The authoring toolkit
 * (scripts/drills/), the content build, the server and the web preview all
 * use it, and the iPhone app ports `sampleAnimation` and `forwardKinematics`
 * to Swift and checks itself against the golden samples that
 * scripts/drills/build.ts writes from THIS code. A change here is a change to
 * the iOS contract: rebuild the fixtures and say so.
 *
 * Pure and browser-safe on purpose: no node: imports, no Prisma, no React.
 *
 * ═══ THE MODEL ═══
 *
 * A loop of `duration` seconds. A figure is a list of KEYS: where the pelvis
 * is, which way the figure faces, and twelve ABSOLUTE bone angles in degrees
 * (thirteen with a racket). Between two keys every number is interpolated
 * linearly in the eased time fraction of the earlier key's `ease`; angles do
 * not wrap, so 350 → 370 is a small turn and 350 → 10 a big one. Two things
 * are discrete and belong to the segment that starts at a key, never
 * interpolated: a ball's `hidden` and a racket's layer (`racketFront`). A
 * ball is a list of positions, each segment optionally lifted by a parabolic
 * `arc`. Props never move. Nothing else exists: no physics at run time, no
 * constraints, no randomness, so every renderer draws the same frame.
 *
 * ═══ ANGLES ═══
 *
 * In the figure's own frame, "forward" is the way it faces. The torso and the
 * head point UP: 0 is straight up, positive leans forward, direction
 * (sin θ, cos θ). Every other bone points DOWN: 0 is straight down, positive
 * swings forward, 90 is horizontal forward, 180 straight up, −90 horizontal
 * backward, direction (sin θ, −cos θ). The world point of a local point is
 * X = x + facing · x_local, Y = y + y_local, so facing −1 mirrors the figure
 * and a facing between the two squeezes it flat: that is how a turn is drawn.
 */

export const FIGURE_FORMAT = 'playerz-figure/1';

export const SURFACES = ['grass', 'turf', 'clay', 'hard', 'indoor'] as const;
export type Surface = (typeof SURFACES)[number];

export const EASES = ['linear', 'in', 'out', 'inOut'] as const;
export type Ease = (typeof EASES)[number];

export const ROLES = ['player', 'partner'] as const;
export type Role = (typeof ROLES)[number];

export const BALL_KINDS = ['football', 'tennis'] as const;
export type BallKind = (typeof BALL_KINDS)[number];

/**
 * The hand that holds a racket, as the camera sees the figure: `near` (the
 * side facing the camera) or `far`. A right-handed player facing right holds
 * it in the near hand; a right-handed partner facing left, in the far hand.
 */
export const RACKET_HANDS = ['near', 'far'] as const;
export type RacketHand = (typeof RACKET_HANDS)[number];

export const PROP_KINDS = [
  'cone',
  'disc',
  'wall',
  'goal',
  'net',
  'line',
  'target',
  'ladder',
  'hurdle',
  'basket',
] as const;
export type PropKind = (typeof PROP_KINDS)[number];

/** Where a wall's body or a goal's net is, seen from its `x`. */
export type PropSide = 'right' | 'left';

/** A point or a direction in the world, metres: x to the right, y up. */
export type Point = [number, number];

/**
 * A figure at one instant: a key without its time, easing and racket layer.
 * The sampler answers one per figure (and the layer beside it); the
 * authoring toolkit's poses extend it (scripts/drills/ik.ts).
 */
export interface Pose {
  /** The pelvis in the world. */
  x: number;
  y: number;
  /** +1 faces right, −1 left; a key holds one of the two. */
  facing: number;
  /** Up-pointing bones: 0 is straight up, positive leans forward. */
  torso: number;
  head: number;
  /** Down-pointing bones: 0 is straight down, positive swings forward. */
  nearUpperArm: number;
  nearForearm: number;
  farUpperArm: number;
  farForearm: number;
  nearThigh: number;
  nearShin: number;
  nearFoot: number;
  farThigh: number;
  farShin: number;
  farFoot: number;
  /** The racket's direction from the grip; on every key of a figure that holds one. */
  racket?: number;
}

/** The twelve bone angles every key has, in the order docs/drills.md lists them. */
export const BONE_ANGLES = [
  'torso',
  'head',
  'nearUpperArm',
  'nearForearm',
  'farUpperArm',
  'farForearm',
  'nearThigh',
  'nearShin',
  'nearFoot',
  'farThigh',
  'farShin',
  'farFoot',
] as const satisfies readonly (keyof Pose)[];
export type BoneAngle = (typeof BONE_ANGLES)[number];

export interface FigureKey extends Pose {
  t: number;
  /**
   * The racket's layer for the segment that STARTS at this key: true on top
   * (after the near arm), false behind the torso (after the far arm and leg,
   * before the torso). When absent, `defaultRacketFront` of the figure's
   * hand. Discrete, like a ball's `hidden`: never interpolated. Only on a
   * figure that holds a racket.
   */
  racketFront?: boolean;
  /** The easing of the segment that STARTS at this key; `linear` when absent. */
  ease?: Ease;
}

export interface Figure {
  role: Role;
  /** A racket in the hand `racketHand` names; every key then carries a `racket` angle. */
  racket: boolean;
  /** The hand that holds the racket; `near` when absent. Only with `racket: true`. */
  racketHand?: RacketHand;
  keys: FigureKey[];
}

export interface BallKey {
  t: number;
  /** The ball's centre. On the ground it is at y = its radius. */
  x: number;
  y: number;
  /** Extra height at the middle of the segment that starts here, 0–6: a flight. */
  arc?: number;
  /** Hides the ball for the segment that starts here. */
  hidden?: boolean;
  ease?: Ease;
}

export interface Ball {
  kind: BallKind;
  keys: BallKey[];
}

export type Prop =
  | { kind: 'cone' | 'disc' | 'net' | 'target' | 'hurdle' | 'basket'; x: number }
  /** The wall's face is at `x`; its body is on `side` (default right). */
  | { kind: 'wall'; x: number; side?: PropSide; height?: number }
  /** The near post is at `x`; the net slopes back on `side` (default right). */
  | { kind: 'goal'; x: number; side?: PropSide }
  | { kind: 'line' | 'ladder'; x: number; x2: number };

/** From `t` on, step `step` (0-based) of the drill's text is the one shown. */
export interface Cue {
  t: number;
  step: number;
}

export interface Animation {
  format: typeof FIGURE_FORMAT;
  /** One loop, seconds. */
  duration: number;
  /**
   * The moment that best shows the drill as a still, seconds in
   * [0, duration): the app shows it under Reduce Motion and before the
   * animation starts, the preview page as the thumbnail. `posterTime`.
   */
  poster?: number;
  /** [xMin, xMax]: the frame's width in the world; its height is 9/16 of it. */
  view: [number, number];
  surface: Surface;
  props: Prop[];
  figures: Figure[];
  balls: Ball[];
  cues?: Cue[];
}

// ─── The rig ─────────────────────────────────────────────────────────────

/** Bone lengths in metres (docs/drills.md, "The rig"). */
export const RIG = {
  /** Pelvis → neck, along the torso. */
  neck: 0.52,
  /** Pelvis → shoulder, along the torso. Both arms start here. */
  shoulder: 0.48,
  /** Neck → head centre, along the head. */
  head: 0.17,
  headRadius: 0.11,
  upperArm: 0.29,
  forearm: 0.26,
  /** Wrist → hand centre, along the forearm. */
  hand: 0.03,
  handRadius: 0.04,
  thigh: 0.44,
  shin: 0.43,
  /** Ankle → toe, along the foot. */
  toe: 0.17,
  /** Ankle → heel, against the foot. */
  heel: 0.05,
  /** A flat foot's centre line above its sole. */
  sole: 0.04,
} as const;

/** The pelvis of a figure standing straight on flat feet: 0.44 + 0.43 + 0.04. */
export const STANDING_PELVIS_Y = RIG.thigh + RIG.shin + RIG.sole;

/** The racket, along its direction d from the grip G: the hand centre of the arm that holds it. */
export const RACKET = {
  /** butt = G − 0.07·d */
  butt: 0.07,
  /** throat = G + 0.30·d */
  throat: 0.3,
  /** head centre = G + 0.46·d */
  head: 0.46,
  /** The head is an ellipse: semi-axis 0.16 along d, 0.12 across. */
  headAlong: 0.16,
  headAcross: 0.12,
} as const;

/** Stroke widths of the bones in metres (docs/drills.md, "Drawing"). */
export const STROKE = {
  torso: 0.16,
  upperArm: 0.085,
  forearm: 0.075,
  thigh: 0.125,
  shin: 0.1,
  foot: 0.08,
} as const;

/**
 * Drawn radius, metres; a ball on the ground has its centre at y = its
 * radius. The tennis ball is about twice life size (0.034 real), so it reads
 * on a phone, and it is drawn on a soft halo (svg.ts `DRAWING.haloRadius`).
 */
export const BALL_RADIUS: Readonly<Record<BallKind, number>> = { football: 0.11, tennis: 0.065 };

/**
 * The racket's layer when a key names none: in front (true) for a near-hand
 * racket, behind the torso (false) for a far-hand one.
 */
export function defaultRacketFront(hand: RacketHand | undefined): boolean {
  return hand !== 'far';
}

/** The poster's time when an animation names none, as a fraction of its duration. */
export const POSTER_DEFAULT = 0.4;

/** The animation's poster frame, seconds: its `poster`, or 0.4 · duration. */
export function posterTime(anim: Pick<Animation, 'duration' | 'poster'>): number {
  return anim.poster ?? POSTER_DEFAULT * anim.duration;
}

/**
 * Every colour of the drawing (docs/drills.md, "Drawing"). The stage is dark
 * in both app themes. Pairs are gradients, top first.
 */
export const COLORS = {
  stage: '#15141D',
  groundLine: '#FFFFFF',
  groundLineOpacity: 0.42,
  surface: {
    grass: ['#2C5338', '#1A2E21'],
    turf: ['#1E5A4A', '#14322A'],
    clay: ['#6E3B2A', '#3B2119'],
    hard: ['#2A4C78', '#192B45'],
    indoor: ['#5B4633', '#33281E'],
  },
  /** Gold at the head to rose at the feet. */
  player: ['#E0A440', '#D9667A'],
  /** Lavender. */
  partner: ['#BCAAFF', '#8E7CE0'],
  shadow: '#000000',
  racketFrame: '#F1EEF9',
  racketGrip: '#3B3650',
  racketStringsOpacity: 0.16,
  football: '#F4F3F8',
  footballPatch: '#2A2734',
  tennis: '#D9EE45',
  tennisSeam: '#FAFAF0',
  cone: '#F0893C',
  marker: '#F2C94C',
  wall: '#2B2937',
  wallFace: '#5E5974',
  white: '#F4F3F8',
  netBody: '#B9B4CB',
  target: '#E8586B',
  basket: '#9C98AE',
} as const;

// ─── The validator's numbers ────────────────────────────────────────────

export const LIMITS = {
  minDuration: 3,
  maxDuration: 12,
  minViewWidth: 3,
  maxViewWidth: 30,
  maxBalls: 3,
  maxArc: 6,
  /** The ground check samples the loop this many times a second. */
  sampleRate: 30,
  /** Ankle, toe and heel centres stay this far above y = 0. */
  footClearance: 0.015,
  /** Every other joint stays this far above y = 0. */
  jointClearance: 0.05,
  /** A visible ball's centre may sink this far below its radius. */
  ballSink: 0.015,
  /** Props sit inside the view, give or take this. */
  propMargin: 2,
  /** The animation's compact JSON, in UTF-8 bytes. */
  maxBytes: 32 * 1024,
} as const;

// ─── Forward kinematics ─────────────────────────────────────────────────

/** Every joint of a figure in world metres. */
export interface Joints {
  pelvis: Point;
  neck: Point;
  shoulder: Point;
  /** The head's centre. */
  head: Point;
  nearElbow: Point;
  nearWrist: Point;
  /** The hand's centre. */
  nearHand: Point;
  farElbow: Point;
  farWrist: Point;
  farHand: Point;
  nearKnee: Point;
  nearAnkle: Point;
  nearToe: Point;
  nearHeel: Point;
  farKnee: Point;
  farAnkle: Point;
  farToe: Point;
  farHeel: Point;
  /** Only when the figure holds a racket. */
  racket?: RacketJoints;
}

export interface RacketJoints {
  butt: Point;
  /** The centre of the hand that holds it (the figure's `racketHand`). */
  grip: Point;
  throat: Point;
  /** The head's centre. */
  head: Point;
  /**
   * The racket's direction d in the world: (facing · sin θ, −cos θ). A unit
   * vector except mid-turn, where the facing squeezes it like every point.
   */
  axis: Point;
}

const RAD = Math.PI / 180;

/** The direction of an up-pointing bone (torso, head): (sin θ, cos θ). */
export function up(deg: number): Point {
  return [Math.sin(deg * RAD), Math.cos(deg * RAD)];
}

/** The direction of a down-pointing bone (limbs, racket): (sin θ, −cos θ). */
export function down(deg: number): Point {
  return [Math.sin(deg * RAD), -Math.cos(deg * RAD)];
}

const along = (from: Point, length: number, dir: Point): Point => [
  from[0] + length * dir[0],
  from[1] + length * dir[1],
];

/**
 * Every joint of `pose` in world metres, with exactly the formulas of
 * docs/drills.md: computed in the figure's own frame from the pelvis, then
 * X = x + facing · x_local, Y = y + y_local. The racket's points come with a
 * `racket` angle, from the grip: the centre of the `racketHand` hand.
 */
export function forwardKinematics(pose: Pose, racketHand: RacketHand = 'near'): Joints {
  const pelvis: Point = [0, 0];
  const torso = up(pose.torso);
  const neck = along(pelvis, RIG.neck, torso);
  const shoulder = along(pelvis, RIG.shoulder, torso);
  const head = along(neck, RIG.head, up(pose.head));

  const arm = (upperArm: number, forearm: number) => {
    const elbow = along(shoulder, RIG.upperArm, down(upperArm));
    const fore = down(forearm);
    const wrist = along(elbow, RIG.forearm, fore);
    return { elbow, wrist, hand: along(wrist, RIG.hand, fore) };
  };
  const leg = (thigh: number, shin: number, foot: number) => {
    const knee = along(pelvis, RIG.thigh, down(thigh));
    const ankle = along(knee, RIG.shin, down(shin));
    const dir = down(foot);
    return { knee, ankle, toe: along(ankle, RIG.toe, dir), heel: along(ankle, -RIG.heel, dir) };
  };
  const near = arm(pose.nearUpperArm, pose.nearForearm);
  const far = arm(pose.farUpperArm, pose.farForearm);
  const nearLeg = leg(pose.nearThigh, pose.nearShin, pose.nearFoot);
  const farLeg = leg(pose.farThigh, pose.farShin, pose.farFoot);

  const world = (p: Point): Point => [pose.x + pose.facing * p[0], pose.y + p[1]];
  const joints: Joints = {
    pelvis: world(pelvis),
    neck: world(neck),
    shoulder: world(shoulder),
    head: world(head),
    nearElbow: world(near.elbow),
    nearWrist: world(near.wrist),
    nearHand: world(near.hand),
    farElbow: world(far.elbow),
    farWrist: world(far.wrist),
    farHand: world(far.hand),
    nearKnee: world(nearLeg.knee),
    nearAnkle: world(nearLeg.ankle),
    nearToe: world(nearLeg.toe),
    nearHeel: world(nearLeg.heel),
    farKnee: world(farLeg.knee),
    farAnkle: world(farLeg.ankle),
    farToe: world(farLeg.toe),
    farHeel: world(farLeg.heel),
  };
  if (pose.racket !== undefined) {
    const d = down(pose.racket);
    const grip = racketHand === 'far' ? far.hand : near.hand;
    joints.racket = {
      butt: world(along(grip, -RACKET.butt, d)),
      grip: world(grip),
      throat: world(along(grip, RACKET.throat, d)),
      head: world(along(grip, RACKET.head, d)),
      axis: [pose.facing * d[0], d[1]],
    };
  }
  return joints;
}

// ─── Sampling ───────────────────────────────────────────────────────────

/** The eased fraction of a segment: `in` = s², `out` = 1 − (1 − s)², `inOut` = s²(3 − 2s). */
export function ease(kind: Ease | undefined, s: number): number {
  switch (kind ?? 'linear') {
    case 'in':
      return s * s;
    case 'out':
      return 1 - (1 - s) * (1 - s);
    case 'inOut':
      return s * s * (3 - 2 * s);
    default:
      return s;
  }
}

/**
 * `t` folded into one loop, [0, duration): the remainder of t / duration with
 * the sign of t (JS `%`, Swift `truncatingRemainder`), plus the duration when
 * it is negative. A tiny negative t can round up to the duration itself,
 * which is the loop's start again, so that is 0; so is a t that is not a
 * finite number (a renderer handed NaN draws the first frame, not nothing).
 */
export function loopTime(duration: number, t: number): number {
  if (!Number.isFinite(t) || !(duration > 0)) return 0;
  const r = t % duration;
  const folded = r < 0 ? r + duration : r;
  // `+ 0` turns −0 into 0.
  return folded >= duration ? 0 : folded + 0;
}

const lerp = (a: number, b: number, s: number) => a + (b - a) * s;

/**
 * The segment of `keys` that `t` falls in and the eased fraction through it.
 * `t` is within [keys[0].t, last.t]; a segment runs from its own key's time
 * up to the next key's (at a key's time, the segment that STARTS there), and
 * the last one also includes its end.
 */
function segmentAt<K extends { t: number; ease?: Ease }>(keys: readonly K[], t: number) {
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1]!.t <= t) i++;
  const a = keys[i]!;
  const b = keys[i + 1] ?? a;
  const span = b.t - a.t;
  const u = span > 0 ? Math.min(1, Math.max(0, (t - a.t) / span)) : 0;
  return { a, b, s: ease(a.ease, u) };
}

/**
 * Whether a figure's racket is drawn in front at `t` (seconds into the
 * loop): the `racketFront` of the key that starts the segment `t` is in (at a
 * key's own time, that key's), or the hand's default. Never interpolated.
 */
export function racketFrontAt(figure: Figure, t: number): boolean {
  const { a } = segmentAt(figure.keys, t);
  return typeof a.racketFront === 'boolean' ? a.racketFront : defaultRacketFront(figure.racketHand);
}

/** A figure's interpolated pose at `t` (seconds into the loop). */
export function figurePoseAt(figure: Figure, t: number): Pose {
  const { a, b, s } = segmentAt(figure.keys, t);
  const pose: Pose = {
    x: lerp(a.x, b.x, s),
    y: lerp(a.y, b.y, s),
    facing: lerp(a.facing, b.facing, s),
    torso: 0,
    head: 0,
    nearUpperArm: 0,
    nearForearm: 0,
    farUpperArm: 0,
    farForearm: 0,
    nearThigh: 0,
    nearShin: 0,
    nearFoot: 0,
    farThigh: 0,
    farShin: 0,
    farFoot: 0,
  };
  for (const angle of BONE_ANGLES) pose[angle] = lerp(a[angle], b[angle], s);
  if (figure.racket === true) pose.racket = lerp(a.racket ?? 0, b.racket ?? 0, s);
  return pose;
}

export interface FigureFrame {
  role: Role;
  facing: number;
  /**
   * Only for a figure that holds a racket: true when the racket is drawn on
   * top (after the near arm), false behind the torso (`racketFrontAt`).
   */
  racketFront?: boolean;
  /** The interpolated key. */
  key: Pose;
  joints: Joints;
}

export interface BallFrame {
  kind: BallKind;
  x: number;
  y: number;
  visible: boolean;
  /** Radians, for the drawing only: −x / radius, so a ball rolling right turns clockwise. */
  rot: number;
}

export interface Frame {
  /** Seconds into the loop: the asked time folded into [0, duration). */
  t: number;
  figures: FigureFrame[];
  balls: BallFrame[];
}

/** A ball at `t` (seconds into the loop). */
export function ballAt(ball: Ball, t: number): BallFrame {
  const { a, b, s } = segmentAt(ball.keys, t);
  const x = lerp(a.x, b.x, s);
  const y = lerp(a.y, b.y, s) + 4 * (a.arc ?? 0) * s * (1 - s);
  return { kind: ball.kind, x, y, visible: a.hidden !== true, rot: -x / BALL_RADIUS[ball.kind] };
}

/**
 * The whole scene at time `t`, which wraps modulo the duration: every figure
 * (its role, facing, racket layer, interpolated key and joints) and every
 * ball. This is the function the iOS port reproduces against the golden
 * samples.
 */
export function sampleAnimation(anim: Animation, t: number): Frame {
  const at = loopTime(anim.duration, t);
  return {
    t: at,
    figures: anim.figures.map((figure): FigureFrame => {
      const key = figurePoseAt(figure, at);
      const hand: RacketHand = figure.racketHand === 'far' ? 'far' : 'near';
      return {
        role: figure.role,
        facing: key.facing,
        ...(figure.racket === true ? { racketFront: racketFrontAt(figure, at) } : {}),
        key,
        joints: forwardKinematics(key, hand),
      };
    }),
    balls: anim.balls.map((ball) => ballAt(ball, at)),
  };
}

// ─── Validation ─────────────────────────────────────────────────────────

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isOneOf = <T extends string>(list: readonly T[], v: unknown): v is T =>
  typeof v === 'string' && (list as readonly string[]).includes(v);

/** A value as a problem sentence quotes it: JSON, cut short. */
function show(v: unknown): string {
  const json = JSON.stringify(v);
  if (json === undefined) return String(v);
  return json.length > 40 ? `${json.slice(0, 39)}…` : json;
}

/** A measured number in a sentence: three decimals at most. */
const metres = (n: number) => String(Math.round(n * 1000) / 1000);

const ANIMATION_FIELDS = [
  'format',
  'duration',
  'poster',
  'view',
  'surface',
  'props',
  'figures',
  'balls',
  'cues',
];
const FIGURE_FIELDS = ['role', 'racket', 'racketHand', 'keys'];
const KEY_NUMBERS = ['x', 'y', 'facing', ...BONE_ANGLES] as const;
const KEY_FIELDS = ['t', ...KEY_NUMBERS, 'racket', 'racketFront', 'ease'];
const BALL_FIELDS = ['kind', 'keys'];
const BALL_KEY_FIELDS = ['t', 'x', 'y', 'arc', 'hidden', 'ease'];
const CUE_FIELDS = ['t', 'step'];
const PROP_FIELDS: Record<PropKind, readonly string[]> = {
  cone: ['kind', 'x'],
  disc: ['kind', 'x'],
  net: ['kind', 'x'],
  target: ['kind', 'x'],
  hurdle: ['kind', 'x'],
  basket: ['kind', 'x'],
  wall: ['kind', 'x', 'side', 'height'],
  goal: ['kind', 'x', 'side'],
  line: ['kind', 'x', 'x2'],
  ladder: ['kind', 'x', 'x2'],
};

function unknownFields(o: Json, known: readonly string[], where: string, problems: string[]) {
  for (const field of Object.keys(o)) {
    if (!known.includes(field))
      problems.push(`${where} has a field the format does not know: ${field}`);
  }
}

/** The `t` rules every key list keeps: 0 first, strictly increasing, the duration last. */
function checkTimes(
  keys: Json[],
  where: string,
  duration: number | null,
  problems: string[],
): boolean {
  const before = problems.length;
  keys.forEach((key, i) => {
    if (!isNumber(key.t)) {
      problems.push(`${where}.keys[${i}].t is not a number`);
      return;
    }
    if (i === 0 && key.t !== 0) problems.push(`${where}.keys[0].t is not 0`);
    const previous = keys[i - 1]?.t;
    if (i > 0 && isNumber(previous) && !(key.t > previous)) {
      problems.push(`${where}.keys[${i}].t is not after keys[${i - 1}].t`);
    }
  });
  const last = keys[keys.length - 1]!;
  if (duration !== null && isNumber(last.t) && last.t !== duration) {
    problems.push(`${where}.keys[${keys.length - 1}].t is not the duration, ${duration}`);
  }
  return problems.length === before;
}

function checkEase(key: Json, where: string, problems: string[]) {
  if (key.ease !== undefined && !isOneOf(EASES, key.ease)) {
    problems.push(`${where}.ease is not one of ${EASES.join(', ')}: ${show(key.ease)}`);
  }
}

const ANGLE_FIELDS: ReadonlySet<string> = new Set<string>([...BONE_ANGLES, 'racket']);

/**
 * Fields on which the last key differs from the first. Angles may differ by
 * whole turns: the sampler folds t into the loop, so 488° at the end and 128°
 * at the start draw the same pose, and a racket that circles once per stroke
 * (or an arm circle) can loop.
 */
function seams(first: Json, last: Json, fields: readonly string[]): string[] {
  return fields.filter((f) => {
    const a = first[f];
    const b = last[f];
    if (a === undefined && b === undefined) return false;
    if (!isNumber(a) || !isNumber(b)) return true;
    const gap = ANGLE_FIELDS.has(f)
      ? Math.abs(b - a - 360 * Math.round((b - a) / 360))
      : Math.abs(b - a);
    return gap > 1e-9;
  });
}

/** UTF-8 length of a string, without TextEncoder (jsdom has none). */
function utf8Bytes(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      bytes += 4;
      i++;
    } else bytes += 3;
  }
  return bytes;
}

/** The feet joints, held to `footClearance`; every other joint to `jointClearance`. */
const FOOT_JOINTS: ReadonlySet<string> = new Set([
  'nearAnkle',
  'nearToe',
  'nearHeel',
  'farAnkle',
  'farToe',
  'farHeel',
]);

export interface ValidateOptions {
  /** How many steps the drill's text has: every cue's `step` must index one. */
  steps?: number;
}

/**
 * What is wrong with an animation, as sentences; empty when it is valid
 * playerz-figure/1. Checks every rule of docs/drills.md: the shape, the
 * limits, the key times, the seamless loop, and, sampling the loop 30 times
 * a second, that no joint and no visible ball goes into the ground. The
 * sampling runs only when the shape is sound enough to sample.
 */
export function validateAnimation(raw: unknown, options: ValidateOptions = {}): string[] {
  if (!isObject(raw)) return ['the animation is not a JSON object'];
  const problems: string[] = [];
  const a = raw;
  unknownFields(a, ANIMATION_FIELDS, 'the animation', problems);

  if (a.format !== FIGURE_FORMAT) {
    problems.push(`"format" is not ${FIGURE_FORMAT}: ${show(a.format)}`);
  }
  const duration =
    isNumber(a.duration) && a.duration >= LIMITS.minDuration && a.duration <= LIMITS.maxDuration
      ? a.duration
      : null;
  if (duration === null) {
    problems.push(
      `"duration" must be ${LIMITS.minDuration} to ${LIMITS.maxDuration} seconds: ${show(a.duration)}`,
    );
  }
  if (
    a.poster !== undefined &&
    !(isNumber(a.poster) && a.poster >= 0 && (duration === null || a.poster < duration))
  ) {
    problems.push(`"poster" must be a time in [0, duration): ${show(a.poster)}`);
  }

  const view = a.view;
  let xMin = 0;
  let xMax = 0;
  const viewOk =
    Array.isArray(view) &&
    view.length === 2 &&
    isNumber(view[0]) &&
    isNumber(view[1]) &&
    view[1] - view[0] >= LIMITS.minViewWidth &&
    view[1] - view[0] <= LIMITS.maxViewWidth;
  if (viewOk) [xMin, xMax] = view as [number, number];
  else {
    problems.push(
      `"view" must be [xMin, xMax], ${LIMITS.minViewWidth} to ${LIMITS.maxViewWidth} m wide: ${show(view)}`,
    );
  }

  if (!isOneOf(SURFACES, a.surface)) {
    problems.push(`"surface" is not one of ${SURFACES.join(', ')}: ${show(a.surface)}`);
  }

  // Props.
  if (!Array.isArray(a.props)) problems.push('"props" must be a list (empty for none)');
  else {
    a.props.forEach((p: unknown, i) => {
      const where = `props[${i}]`;
      if (!isObject(p)) {
        problems.push(`${where} is not an object`);
        return;
      }
      if (!isOneOf(PROP_KINDS, p.kind)) {
        problems.push(`${where}.kind is not one of ${PROP_KINDS.join(', ')}: ${show(p.kind)}`);
        return;
      }
      unknownFields(p, PROP_FIELDS[p.kind], where, problems);
      const xs = PROP_FIELDS[p.kind].includes('x2') ? (['x', 'x2'] as const) : (['x'] as const);
      for (const field of xs) {
        const v = p[field];
        if (!isNumber(v)) problems.push(`${where}.${field} is not a number`);
        else if (viewOk && (v < xMin - LIMITS.propMargin || v > xMax + LIMITS.propMargin)) {
          problems.push(
            `${where}.${field} is outside the view ± ${LIMITS.propMargin} m: ${metres(v)}`,
          );
        }
      }
      if (p.side !== undefined && p.side !== 'right' && p.side !== 'left') {
        problems.push(`${where}.side must be right or left: ${show(p.side)}`);
      }
      if (p.height !== undefined && !(isNumber(p.height) && p.height > 0)) {
        problems.push(`${where}.height must be a positive number of metres: ${show(p.height)}`);
      }
    });
  }

  // Figures. `sampleable` stays true while the keys are sound enough to sample.
  let sampleable = duration !== null;
  const figures = Array.isArray(a.figures) ? a.figures : null;
  if (figures === null || figures.length < 1 || figures.length > 2) {
    problems.push('"figures" must hold one or two');
    sampleable = false;
  } else {
    const roles = figures.map((f: unknown) => (isObject(f) ? f.role : undefined));
    const players = roles.filter((r) => r === 'player').length;
    if (players !== 1) problems.push(`"figures" must hold exactly one player, not ${players}`);
    if (roles.filter((r) => r === 'partner').length > 1) {
      problems.push('"figures" may hold at most one partner');
    }
    figures.forEach((f: unknown, i) => {
      const where = `figures[${i}]`;
      if (!isObject(f)) {
        problems.push(`${where} is not an object`);
        sampleable = false;
        return;
      }
      unknownFields(f, FIGURE_FIELDS, where, problems);
      if (!isOneOf(ROLES, f.role))
        problems.push(`${where}.role is not player or partner: ${show(f.role)}`);
      if (typeof f.racket !== 'boolean') problems.push(`${where}.racket must be true or false`);
      if (f.racketHand !== undefined) {
        if (!isOneOf(RACKET_HANDS, f.racketHand)) {
          problems.push(`${where}.racketHand must be near or far: ${show(f.racketHand)}`);
        } else if (f.racket !== true) {
          problems.push(`${where}.racketHand is set, but the figure holds no racket`);
        }
      }
      const keys = Array.isArray(f.keys) ? f.keys : null;
      if (keys === null || keys.length < 2) {
        problems.push(`${where}.keys must hold at least two`);
        sampleable = false;
        return;
      }
      if (!keys.every(isObject)) {
        problems.push(`${where}.keys must all be objects`);
        sampleable = false;
        return;
      }
      if (!checkTimes(keys, where, duration, problems)) sampleable = false;
      keys.forEach((key, k) => {
        const at = `${where}.keys[${k}]`;
        unknownFields(key, KEY_FIELDS, at, problems);
        for (const field of KEY_NUMBERS) {
          if (!isNumber(key[field])) {
            problems.push(`${at}.${field} is not a number`);
            sampleable = false;
          }
        }
        if (isNumber(key.facing) && key.facing !== 1 && key.facing !== -1) {
          problems.push(`${at}.facing must be 1 or -1: ${show(key.facing)}`);
        }
        if (f.racket === true && !isNumber(key.racket)) {
          problems.push(`${at}.racket is missing: the figure holds a racket`);
          sampleable = false;
        } else if (f.racket !== true && key.racket !== undefined) {
          // Nothing would draw it: most likely "racket": true was forgotten.
          problems.push(`${at}.racket is set, but the figure holds no racket`);
        }
        if (key.racketFront !== undefined) {
          if (typeof key.racketFront !== 'boolean') {
            problems.push(`${at}.racketFront must be true or false`);
          } else if (f.racket !== true) {
            problems.push(`${at}.racketFront is set, but the figure holds no racket`);
          }
        }
        checkEase(key, at, problems);
      });
      const differ = seams(keys[0]!, keys[keys.length - 1]!, [...KEY_NUMBERS, 'racket']);
      if (differ.length > 0) {
        problems.push(
          `${where} does not loop: its last key differs from its first on ${differ.join(', ')}`,
        );
      }
    });
  }

  // Balls.
  const balls = Array.isArray(a.balls) ? a.balls : null;
  if (balls === null) {
    problems.push('"balls" must be a list (empty for none)');
    sampleable = false;
  } else {
    if (balls.length > LIMITS.maxBalls)
      problems.push(`"balls" may hold at most ${LIMITS.maxBalls}`);
    balls.forEach((b: unknown, i) => {
      const where = `balls[${i}]`;
      if (!isObject(b)) {
        problems.push(`${where} is not an object`);
        sampleable = false;
        return;
      }
      unknownFields(b, BALL_FIELDS, where, problems);
      if (!isOneOf(BALL_KINDS, b.kind)) {
        problems.push(`${where}.kind is not one of ${BALL_KINDS.join(', ')}: ${show(b.kind)}`);
        sampleable = false;
      }
      const keys = Array.isArray(b.keys) ? b.keys : null;
      if (keys === null || keys.length < 2 || !keys.every(isObject)) {
        problems.push(`${where}.keys must hold at least two objects`);
        sampleable = false;
        return;
      }
      if (!checkTimes(keys, where, duration, problems)) sampleable = false;
      keys.forEach((key, k) => {
        const at = `${where}.keys[${k}]`;
        unknownFields(key, BALL_KEY_FIELDS, at, problems);
        for (const field of ['x', 'y'] as const) {
          if (!isNumber(key[field])) {
            problems.push(`${at}.${field} is not a number`);
            sampleable = false;
          }
        }
        if (
          key.arc !== undefined &&
          !(isNumber(key.arc) && key.arc >= 0 && key.arc <= LIMITS.maxArc)
        ) {
          problems.push(`${at}.arc must be 0 to ${LIMITS.maxArc}: ${show(key.arc)}`);
          sampleable = false;
        }
        if (key.hidden !== undefined && typeof key.hidden !== 'boolean') {
          problems.push(`${at}.hidden must be true or false`);
        }
        checkEase(key, at, problems);
      });
      const differ = seams(keys[0]!, keys[keys.length - 1]!, ['x', 'y']);
      if (differ.length > 0) {
        problems.push(
          `${where} does not loop: its last key differs from its first on ${differ.join(', ')}`,
        );
      }
    });
  }

  // Cues.
  const cues = a.cues;
  if (cues !== undefined) {
    if (!Array.isArray(cues)) problems.push('"cues" must be a list');
    else {
      cues.forEach((c: unknown, i) => {
        const where = `cues[${i}]`;
        if (!isObject(c)) {
          problems.push(`${where} is not an object`);
          return;
        }
        unknownFields(c, CUE_FIELDS, where, problems);
        if (!isNumber(c.t)) problems.push(`${where}.t is not a number`);
        else {
          if (c.t < 0 || (duration !== null && c.t >= duration)) {
            problems.push(`${where}.t must be in [0, duration): ${show(c.t)}`);
          }
          const before: unknown = cues[i - 1];
          const previous = isObject(before) ? before.t : undefined;
          if (i > 0 && isNumber(previous) && !(c.t > previous)) {
            problems.push(`${where}.t is not after cues[${i - 1}].t`);
          }
        }
        if (!(Number.isInteger(c.step) && (c.step as number) >= 0)) {
          problems.push(`${where}.step is not a step index: ${show(c.step)}`);
        } else if (options.steps !== undefined && (c.step as number) >= options.steps) {
          problems.push(
            `${where}.step is ${String(c.step)}, but the drill has ${options.steps} steps`,
          );
        }
      });
    }
  }

  // The ground, 30 times a second.
  if (sampleable) problems.push(...groundProblems(a as unknown as Animation));

  const bytes = utf8Bytes(JSON.stringify(a));
  if (bytes > LIMITS.maxBytes) {
    problems.push(`the animation is ${bytes} bytes of JSON; at most ${LIMITS.maxBytes}`);
  }
  return problems;
}

/** Every joint and visible ball that dips too low, at its lowest. */
function groundProblems(anim: Animation): string[] {
  const lowest = new Map<string, { y: number; t: number; need: number; sentence: string }>();
  const note = (id: string, y: number, t: number, need: number, sentence: string) => {
    const seen = lowest.get(id);
    if (y < need && (seen === undefined || y < seen.y)) lowest.set(id, { y, t, need, sentence });
  };
  const samples = Math.ceil(anim.duration * LIMITS.sampleRate - 1e-9);
  for (let i = 0; i < samples; i++) {
    const t = i / LIMITS.sampleRate;
    const frame = sampleAnimation(anim, t);
    frame.figures.forEach((figure, f) => {
      const { racket, ...body } = figure.joints;
      const points: Array<[string, Point]> = Object.entries(body);
      if (racket) {
        points.push(['racket.butt', racket.butt], ['racket.throat', racket.throat]);
        points.push(['racket.head', racket.head]);
      }
      for (const [name, p] of points) {
        const foot = FOOT_JOINTS.has(name);
        const need = foot ? LIMITS.footClearance : LIMITS.jointClearance;
        note(
          `f${f}.${name}`,
          p[1],
          t,
          need,
          `figures[${f}].${name} is %y above the ground at %t s; ${foot ? 'a foot' : 'a joint'} needs at least ${need}`,
        );
      }
    });
    frame.balls.forEach((ball, b) => {
      if (!ball.visible) return;
      const need = BALL_RADIUS[ball.kind] - LIMITS.ballSink;
      note(
        `b${b}`,
        ball.y,
        t,
        need,
        `balls[${b}] is %y above the ground at %t s; a visible ${ball.kind}'s centre needs at least ${metres(need)}`,
      );
    });
  }
  return [...lowest.values()].map((v) =>
    v.sentence.replace('%y', metres(v.y)).replace('%t', metres(v.t)),
  );
}
