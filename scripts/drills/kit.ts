/**
 * THE DRILL AUTHORING KIT: one drill's animation as a short script.
 *
 *   import { drill } from '../../kit';
 *   import { ready, passContact } from '../../poses';
 *
 *   const d = drill({ duration: 3.2, view: [-1, 5.6], surface: 'grass' });
 *   d.prop({ kind: 'wall', x: 5 });
 *   const p = d.player();
 *   p.at(0, ready(0.5), 'inOut').at(1.1, passContact(0.8)).loop();
 *   const b = d.ball('football');
 *   b.at(0, [3, 0.11]).roll(1.1, 1.05).roll(1.7, 4.89).roll(3.2, 3).loop();
 *   d.cue(0, 0).poster(1.1);
 *   export default d.build();
 *
 * A key's easing is the easing of the segment that STARTS at it (the format's
 * rule), so `at(t, pose, 'out')` means "leave this pose decelerating". Balls
 * are written as segments: each call says where the ball is at the END of the
 * segment and how it gets there (a straight line, a flight under gravity, a
 * roll), and the kit sets the earlier key's `arc`, `ease` and `hidden`.
 *
 * A racket figure's hand is the figure's (`player({ racket: true,
 * racketHand: 'far' })`), and every pose it is given must hold the racket in
 * that hand (the pose library's `racketHand` option). A pose's `racketFront`
 * becomes its key's: the racket's layer for the segment that starts there.
 *
 * Numbers are rounded to 0.1 mm and 0.0001° as keys are added: the JSON
 * stays small (the format allows 32 KB) and nothing visible changes.
 *
 * Framing: a view at most 9 m wide with one figure, 12 m with two
 * (`framingWarning`), so the figures read on the app's card.
 *
 * `build()` does not validate; `npx tsx scripts/drills/sheet.ts <id>` prints
 * the problems and draws the frames, and build.ts refuses an invalid drill.
 */
import {
  BALL_RADIUS,
  BONE_ANGLES,
  FIGURE_FORMAT,
  RIG,
  ballAt as ballFrameAt,
  defaultRacketFront,
  down,
  ease as easeOf,
  figurePoseAt,
  forwardKinematics,
  racketFrontAt,
  sampleAnimation,
  type Animation,
  type BallKey,
  type BallKind,
  type Cue,
  type Ease,
  type Figure,
  type FigureKey,
  type Point,
  type Prop,
  type RacketHand,
  type Role,
  type Surface,
} from '../../src/lib/drills/motion';

import {
  JOINT_LIMITS,
  armReadings,
  isOutside,
  jointReadings,
  legTo,
  wrapNear,
  type JointReading,
  type Pose,
  type Side,
} from './ik';

export type { Pose } from './ik';

/** Gravity, m/s², in real time. */
export const G = 9.81;

const round = (v: number) => {
  const r = Math.round(v * 1e4) / 1e4;
  return r === 0 ? 0 : r;
};

export interface DrillSpec {
  /** One loop, 3–12 s. */
  duration: number;
  /** [xMin, xMax], 3–30 m. The frame is 16:9; the ground line at 80 % of its height. */
  view: [number, number];
  surface: Surface;
  /**
   * Slow motion: animation seconds per real second (default 1). Flights then
   * fall with G / slow², so a slowed ball still flies a true parabola.
   */
  slow?: number;
}

export function drill(spec: DrillSpec): Drill {
  return new Drill(spec);
}

/** A racket figure's options: `racketHand: 'far'` for the right-handed partner facing left. */
export interface FigureOptions {
  racket?: boolean;
  /** The hand that holds the racket (default near); only with `racket: true`. */
  racketHand?: RacketHand;
}

export class Drill {
  readonly duration: number;
  readonly view: [number, number];
  readonly surface: Surface;
  /** Gravity in animation time, m/s². */
  readonly gravity: number;
  private readonly props: Prop[] = [];
  private readonly figures: FigureTrack[] = [];
  private readonly balls: BallTrack[] = [];
  private readonly cues: Cue[] = [];
  private posterAt: number | undefined;

  constructor(spec: DrillSpec) {
    this.duration = spec.duration;
    this.view = spec.view;
    this.surface = spec.surface;
    const slow = spec.slow ?? 1;
    this.gravity = G / (slow * slow);
  }

  prop(prop: Prop): this {
    this.props.push(prop);
    return this;
  }

  /** The drill's athlete. `racket: true` puts a racket in the near hand, or in `racketHand`. */
  player(options: FigureOptions = {}): FigureTrack {
    return this.figure('player', options);
  }

  /**
   * A second athlete, drawn in lavender. A right-handed partner facing left
   * holds the racket in the far hand: `partner({ racket: true, racketHand: 'far' })`.
   */
  partner(options: FigureOptions = {}): FigureTrack {
    return this.figure('partner', options);
  }

  private figure(role: Role, options: FigureOptions): FigureTrack {
    const racket = options.racket ?? false;
    if (options.racketHand !== undefined && !racket)
      throw new Error(`${role}: racketHand needs racket: true`);
    const track = new FigureTrack(this, role, racket, options.racketHand ?? 'near');
    this.figures.push(track);
    return track;
  }

  ball(kind: BallKind): BallTrack {
    const track = new BallTrack(this, kind);
    this.balls.push(track);
    return track;
  }

  /** From `t` on, the app shows step `step` (0-based) of the drill's text. */
  cue(t: number, step: number): this {
    this.cues.push({ t: round(t), step });
    return this;
  }

  /**
   * The poster frame: the moment that best shows the drill as a still (the
   * contact, or the most telling pose), in [0, duration). Without one the app
   * shows 0.4 · duration. `sheet.ts <id> --poster` draws it at card size.
   */
  poster(t: number): this {
    if (!(t >= 0 && t < this.duration))
      throw new Error(`the poster at ${t} s is not in [0, ${this.duration})`);
    this.posterAt = round(t);
    return this;
  }

  /** The playerz-figure/1 object. */
  build(): Animation {
    const anim: Animation = {
      format: FIGURE_FORMAT,
      duration: this.duration,
      ...(this.posterAt !== undefined ? { poster: this.posterAt } : {}),
      view: this.view,
      surface: this.surface,
      props: this.props,
      figures: this.figures.map((f): Figure => ({
        role: f.role,
        racket: f.racket,
        ...(f.racket && f.racketHand === 'far' ? { racketHand: f.racketHand } : {}),
        keys: f.keys,
      })),
      balls: this.balls.map((b) => ({ kind: b.kind, keys: b.keys })),
    };
    if (this.cues.length > 0) anim.cues = [...this.cues].sort((a, b) => a.t - b.t);
    return anim;
  }
}

/**
 * A pose's format fields only, rounded: a key passed back in (`hold`, `loop`)
 * brings no `t` or `ease` with it. `racket` only for a figure that holds one,
 * and then the pose's `racketFront` where it is not the hand's default. A
 * field that is not a finite number throws here, at the line that made it,
 * not later as a validator problem; so does a pose that holds the racket in
 * the other hand.
 */
function poseFields(pose: Pose, figure: FigureTrack, who: string): Omit<FigureKey, 't'> {
  const out = { x: round(pose.x), y: round(pose.y), facing: pose.facing } as Omit<FigureKey, 't'>;
  for (const angle of BONE_ANGLES) out[angle] = round(pose[angle]);
  if (figure.racket) {
    if (pose.racket === undefined)
      throw new Error(`${who}: the figure holds a racket, but the pose has no racket angle`);
    if (pose.racketHand !== undefined && pose.racketHand !== figure.racketHand) {
      throw new Error(
        `${who}: the pose holds the racket in the ${pose.racketHand} hand and the figure in the ${figure.racketHand}: build it with racketHand: '${figure.racketHand}'`,
      );
    }
    out.racket = round(pose.racket);
  }
  for (const [field, value] of Object.entries(out)) {
    if (!Number.isFinite(value)) throw new Error(`${who}: the pose's ${field} is ${String(value)}`);
  }
  if (out.facing !== 1 && out.facing !== -1)
    throw new Error(`${who}: a key faces 1 or -1, not ${out.facing}`);
  if (figure.racket) setFront(out, pose.racketFront ?? figure.front, figure.racketHand);
  return out;
}

/** Sets a key's easing; `linear` is the format's default, so it is left out. */
function setEase(key: { ease?: Ease }, ease: Ease | undefined) {
  if (ease === undefined || ease === 'linear') delete key.ease;
  else key.ease = ease;
}

/** Sets a key's racket layer; the hand's default is left out. */
function setFront(key: { racketFront?: boolean }, front: boolean, hand: RacketHand) {
  if (front === defaultRacketFront(hand)) delete key.racketFront;
  else key.racketFront = front;
}

/** How a figure moves from its last key to the next pose (`move`, `loop`). */
export interface MoveOptions {
  /** In-between keys, default 2: more keep planted feet closer to still. */
  keys?: number;
  /** How high a stepping foot's ankle arcs at its middle, metres (default 0.07). */
  lift?: number;
  /**
   * The least air under a foot that is in the air at both ends, at the
   * in-between keys (default 0.02 m; 0 leaves it to the angles).
   */
  clear?: number;
  /** The body's easing over the whole move (default inOut). */
  ease?: Ease;
  /**
   * With a racket whose layer changes in this move: where (0 to 1 of the
   * move's time) the racket takes the layer of the pose it moves to, at the
   * first key from there on: the starting key at 0, the in-betweens at
   * k/(keys + 1), the arrival at 1 (the default). Put the change where the
   * racket is clear of the torso and the head, so nothing jumps.
   */
  layerAt?: number;
}

export class FigureTrack {
  readonly keys: FigureKey[] = [];

  constructor(
    readonly drill: Drill,
    readonly role: Role,
    readonly racket: boolean,
    readonly racketHand: RacketHand = 'near',
  ) {}

  /** The racket's layer when a pose names none: the hand's default. */
  get front(): boolean {
    return defaultRacketFront(this.racketHand);
  }

  /** The layer a key draws the racket on: its own, or the hand's default. */
  private frontOf(key: FigureKey): boolean {
    return key.racketFront ?? this.front;
  }

  /** The time of the last key, 0 before the first. */
  get end(): number {
    return this.keys[this.keys.length - 1]?.t ?? 0;
  }

  /**
   * A key at `t`: the pose, and the easing of the segment that starts here
   * (`inOut` to leave a held pose smoothly, `out` to decelerate into the
   * next, `in` to accelerate into a strike).
   */
  at(t: number, pose: Pose, ease?: Ease): this {
    // Compared as written: two times closer than the rounding would collide.
    const time = round(t);
    const last = this.keys[this.keys.length - 1];
    if (!last && time !== 0)
      throw new Error(`${this.role}: the first key must be at 0 s, not ${t}`);
    if (last && !(time > last.t)) {
      throw new Error(`${this.role}: a key at ${t} s is not after the last one at ${last.t} s`);
    }
    if (time > this.drill.duration)
      throw new Error(`${this.role}: a key at ${t} s is after the end of the loop`);
    const key: FigureKey = { t: time, ...poseFields(pose, this, `${this.role} at ${t} s`) };
    setEase(key, ease);
    this.keys.push(key);
    return this;
  }

  /** A key `dt` after the last one. */
  after(dt: number, pose: Pose, ease?: Ease): this {
    return this.at(this.end + dt, pose, ease);
  }

  /** The last pose again at `t`: the figure holds still until then. */
  hold(t: number, ease?: Ease): this {
    const last = this.keys[this.keys.length - 1];
    if (!last) throw new Error(`${this.role}: nothing to hold yet`);
    return this.at(t, last, ease);
  }

  /**
   * Closes the loop: the first key's pose again at the duration. Each angle
   * is written as the turn of it nearest the last key's (the format lets the
   * seam differ by whole turns), so a racket that has circled once comes
   * round the short way. With `move` options the closing segment is a move,
   * whose in-betweens can take the first key's racket layer (`layerAt`). The
   * closing key itself starts no segment, so it carries no layer.
   */
  loop(options?: MoveOptions): this {
    const first = this.keys[0];
    const last = this.keys[this.keys.length - 1];
    if (!first || !last) throw new Error(`${this.role}: nothing to loop yet`);
    const close: FigureKey = { ...first };
    for (const angle of BONE_ANGLES) close[angle] = wrapNear(first[angle], last[angle]);
    if (first.racket !== undefined && last.racket !== undefined)
      close.racket = wrapNear(first.racket, last.racket);
    if (options) this.move(this.drill.duration, close, options);
    else this.at(this.drill.duration, close);
    delete this.keys[this.keys.length - 1]!.racketFront;
    return this;
  }

  /** The format's figure as it stands. */
  private asFigure(): Figure {
    return { role: this.role, racket: this.racket, racketHand: this.racketHand, keys: this.keys };
  }

  /**
   * The interpolated pose at `t`, as the app will draw it: with a racket, in
   * the figure's hand and on the layer drawn at `t`, so `sweetSpot` and the
   * other racket helpers can take it.
   */
  poseAt(t: number): Pose {
    const pose: Pose = figurePoseAt(this.asFigure(), t);
    if (!this.racket) return pose;
    return { ...pose, racketHand: this.racketHand, racketFront: racketFrontAt(this.asFigure(), t) };
  }

  /**
   * Moves from the last key to `to`, arriving at `t`, with `keys` in-between
   * keys that keep the feet honest. Angles alone would let a planted foot
   * drift and a swinging toe scrape the ground, so for each foot:
   *
   *  - on the ground at the same spot in both poses (its ankle when flat,
   *    its toe or heel when that is what touches): pinned there exactly, the
   *    leg solved by IK, the foot angle blending (so a heel can rise);
   *  - on the ground in either pose and somewhere else in the other: it
   *    travels on an arc `lift` metres high at its middle (a step, a lift-off
   *    or a landing);
   *  - in the air in both: left to the angles, except that an in-between key
   *    lifts it when it would pass closer than `clear` to the ground (a
   *    swinging leg is longest under the hip, where its toe would scrape).
   *
   * At the in-between keys a foot in the air (the last two cases) is also
   * kept inside what an ankle can bend.
   *
   * Easing: the body follows `ease` (default inOut) over the whole move. The
   * in-between keys sit on that curve and the segments between them are
   * linear, except that the first leaves from rest when the curve does (`in`,
   * `inOut`) and the last arrives at rest when it does (`out`, `inOut`); with
   * `keys: 0` the one segment carries the easing itself. So an `inOut` move
   * STOPS at its pose: move through a passing pose with `linear`, or `in`
   * into a strike and `out` after it.
   *
   * A turn (facing 1 to −1) cannot have in-between keys, since every key
   * faces 1 or −1: it is one segment, `keys: 0` (or `at`), and its feet are
   * left to the angles.
   */
  move(t: number, to: Pose, options: MoveOptions = {}): this {
    const from = this.keys[this.keys.length - 1];
    if (!from) throw new Error(`${this.role}: move needs a key to start from`);
    const n = options.keys ?? 2;
    if (!Number.isInteger(n) || n < 0)
      throw new Error(`${this.role}: move keys is a whole number, 0 or more, not ${n}`);
    const turns = to.facing !== from.facing;
    if (turns && n > 0) {
      throw new Error(
        `${this.role}: the move to ${t} s turns (facing ${from.facing} to ${to.facing}): a turn is one segment, so pass keys: 0`,
      );
    }
    const lift = options.lift ?? 0.07;
    const clear = options.clear ?? 0.02;
    const kind = options.ease ?? 'inOut';
    const layerAt = options.layerAt ?? 1;
    if (!(layerAt >= 0 && layerAt <= 1))
      throw new Error(`${this.role}: layerAt is 0 to 1, not ${layerAt}`);
    // The racket's layer: the starting key's until `layerAt`, then the arriving pose's.
    const was = this.frontOf(from);
    const will = to.racketFront ?? this.front;
    const layer = (u: number) => (u >= layerAt ? will : was);
    if (this.racket) setFront(from, layer(0), this.racketHand);
    if (n === 0) {
      setEase(from, kind);
      return this.at(t, to);
    }
    setEase(from, kind === 'in' || kind === 'inOut' ? 'in' : 'linear');
    const last: Ease = kind === 'out' || kind === 'inOut' ? 'out' : 'linear';
    const plans = { near: footPlan(from, to, 'near'), far: footPlan(from, to, 'far') };
    for (let k = 1; k <= n; k++) {
      const u = k / (n + 1);
      const s = easeOf(kind, u);
      let pose: Pose = { ...mix(from, to, s), racketHand: this.racketHand, racketFront: layer(u) };
      for (const side of ['near', 'far'] as const)
        pose = placeFoot(pose, side, plans[side], s, lift, clear);
      this.at(from.t + (t - from.t) * u, pose, k === n ? last : undefined);
    }
    return this.at(t, to);
  }
}

type FootPlan =
  | { kind: 'pinned'; by: 'ankle' | 'toe' | 'heel'; at: Point; foot: [number, number] }
  /**
   * A travelling foot. Its angle blends as an absolute angle: blending it
   * relative to the shin follows the leg better in the air, but sweeps a toe
   * along the ground as it lifts off or lands on it.
   */
  | { kind: 'arc'; from: Point; to: Point; foot: [number, number] }
  | { kind: 'free' };

const FOOT_FIELD = { near: 'nearFoot', far: 'farFoot' } as const;

function footContact(pose: Pose, side: Side) {
  const j = forwardKinematics(pose);
  const [heel, ankle, toe] =
    side === 'near' ? [j.nearHeel, j.nearAnkle, j.nearToe] : [j.farHeel, j.farAnkle, j.farToe];
  const downAt = RIG.sole + 0.004;
  return { heel, ankle, toe, heelDown: heel[1] <= downAt, toeDown: toe[1] <= downAt };
}

function footPlan(a: Pose, b: Pose, side: Side): FootPlan {
  const ca = footContact(a, side);
  const cb = footContact(b, side);
  const foot: [number, number] = [a[FOOT_FIELD[side]], b[FOOT_FIELD[side]]];
  const grounded = (c: typeof ca) => c.heelDown || c.toeDown;
  const near = (p: Point, q: Point) =>
    Math.abs(p[0] - q[0]) < 0.015 && Math.abs(p[1] - q[1]) < 0.015;
  if (grounded(ca) && grounded(cb)) {
    if (ca.heelDown && ca.toeDown && cb.heelDown && cb.toeDown && near(ca.ankle, cb.ankle)) {
      return { kind: 'pinned', by: 'ankle', at: ca.ankle, foot };
    }
    if (ca.toeDown && cb.toeDown && near(ca.toe, cb.toe))
      return { kind: 'pinned', by: 'toe', at: ca.toe, foot };
    if (ca.heelDown && cb.heelDown && near(ca.heel, cb.heel))
      return { kind: 'pinned', by: 'heel', at: ca.heel, foot };
  }
  if ((grounded(ca) || grounded(cb)) && !near(ca.ankle, cb.ankle)) {
    return { kind: 'arc', from: ca.ankle, to: cb.ankle, foot };
  }
  return { kind: 'free' };
}

/** The pose with one foot placed by its plan at blend `s`. */
function placeFoot(
  pose: Pose,
  side: Side,
  plan: FootPlan,
  s: number,
  lift: number,
  clear: number,
): Pose {
  if (plan.kind === 'free') return clearOfGround(pose, side, clear);
  if (plan.kind === 'pinned') {
    const foot = plan.foot[0] + (plan.foot[1] - plan.foot[0]) * s;
    const d = down(foot);
    const dir: Point = [pose.facing * d[0], d[1]];
    const at = plan.at;
    const ankle: Point =
      plan.by === 'ankle'
        ? at
        : plan.by === 'toe'
          ? [at[0] - RIG.toe * dir[0], at[1] - RIG.toe * dir[1]]
          : [at[0] + RIG.heel * dir[0], at[1] + RIG.heel * dir[1]];
    return legTo({ ...pose, [FOOT_FIELD[side]]: foot }, side, ankle);
  }
  // A foot lifts before it travels and sets down after: no speed along the
  // ground at either end, so it never slides as it leaves or lands.
  const along = s * s * (3 - 2 * s);
  const x = plan.from[0] + (plan.to[0] - plan.from[0]) * along;
  const y = plan.from[1] + (plan.to[1] - plan.from[1]) * s + lift * Math.sin(Math.PI * s);
  const foot = plan.foot[0] + (plan.foot[1] - plan.foot[0]) * s;
  return withinAnkle(legTo({ ...pose, [FOOT_FIELD[side]]: foot }, side, [x, y]), side);
}

const SHIN_FIELD = { near: 'nearShin', far: 'farShin' } as const;

/**
 * A foot in the air turned back inside what an ankle can do (JOINT_LIMITS):
 * the foot angle blends as an absolute angle while IK moves the shin, so
 * mid-step the two can disagree by more than an ankle bends. Its two ends
 * are the author's poses, where it does not happen.
 */
function withinAnkle(pose: Pose, side: Side): Pose {
  const [lo, hi] = JOINT_LIMITS.ankle;
  const raw = pose[FOOT_FIELD[side]] - pose[SHIN_FIELD[side]];
  // The bend as drawn: whole turns between foot and shin do not count.
  const relative = raw - 360 * Math.round((raw - (lo + hi) / 2) / 360);
  if (relative >= lo && relative <= hi) return pose;
  const turned = Math.min(hi, Math.max(lo, relative)) - relative;
  return { ...pose, [FOOT_FIELD[side]]: pose[FOOT_FIELD[side]] + turned };
}

/**
 * A foot in the air with at least `clear` metres between its sole and the
 * ground: the ankle raised by what is missing, the foot angle kept. A leg
 * that cannot fold that far is left as it is.
 */
function clearOfGround(pose: Pose, side: Side, clear: number): Pose {
  pose = withinAnkle(pose, side);
  if (!(clear > 0)) return pose;
  const c = footContact(pose, side);
  const air = Math.min(c.heel[1], c.ankle[1], c.toe[1]) - RIG.sole;
  if (air >= clear) return pose;
  try {
    return withinAnkle(legTo(pose, side, [c.ankle[0], c.ankle[1] + clear - air]), side);
  } catch {
    return pose;
  }
}

export interface FlyOptions {
  /**
   * The segment's arc. By default the arc of a free flight under the drill's
   * gravity for the segment's time, g·T²/8: whatever the endpoints, the ball
   * then flies the parabola it would really fly in that time.
   */
  arc?: number;
}

export interface RollOptions {
  ease?: Ease;
  /**
   * Rolls with a constant deceleration, ending at this fraction of its
   * starting speed (0 stops it, like ease `out`). Written as straight
   * sub-segments a tenth of a second apart, exact at their ends.
   */
  slowTo?: number;
}

export class BallTrack {
  readonly keys: BallKey[] = [];
  readonly radius: number;

  constructor(
    readonly drill: Drill,
    readonly kind: BallKind,
  ) {
    this.radius = BALL_RADIUS[kind];
  }

  get end(): number {
    return this.keys[this.keys.length - 1]?.t ?? 0;
  }

  /** Where the ball is at the end of the track. */
  get last(): Point {
    const last = this.keys[this.keys.length - 1];
    if (!last) throw new Error(`${this.kind}: no keys yet`);
    return [last.x, last.y];
  }

  /** On the ground at x: [x, radius]. */
  ground(x: number): Point {
    return [x, this.radius];
  }

  private push(
    t: number,
    p: Point,
    segment: { arc?: number; ease?: Ease; hidden?: boolean },
  ): this {
    // Compared as written: two times closer than the rounding would collide.
    const time = round(t);
    const last = this.keys[this.keys.length - 1];
    if (last && !(time > last.t))
      throw new Error(`${this.kind}: a key at ${t} s is not after the last one at ${last.t} s`);
    if (!last && time !== 0)
      throw new Error(`${this.kind}: the first key must be at 0 s, not ${t}`);
    if (time > this.drill.duration)
      throw new Error(`${this.kind}: a key at ${t} s is after the end of the loop`);
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1]))
      throw new Error(`${this.kind}: the key at ${t} s is not a point: [${p.join(', ')}]`);
    if (segment.arc !== undefined && !(segment.arc >= 0))
      throw new Error(`${this.kind}: the flight to ${t} s has arc ${segment.arc}; at least 0`);
    if (last) {
      if (segment.arc) last.arc = round(segment.arc);
      setEase(last, segment.ease);
      if (segment.hidden) last.hidden = true;
    }
    this.keys.push({ t: time, x: round(p[0]), y: round(p[1]) });
    return this;
  }

  /** The first key, or a straight line to `p`, arriving at `t`. */
  at(t: number, p: Point, ease?: Ease): this {
    return this.push(t, p, { ease });
  }

  /** A flight to `p`, arriving at `t`: by default a true parabola under gravity. */
  fly(t: number, p: Point, options: FlyOptions = {}): this {
    const span = t - this.end;
    return this.push(t, p, { arc: options.arc ?? (this.drill.gravity * span * span) / 8 });
  }

  /** A flight that lands on the ground at x at `t`. */
  bounce(t: number, x: number, options: FlyOptions = {}): this {
    return this.fly(t, this.ground(x), options);
  }

  /** Along the ground to x, arriving at `t`. */
  roll(t: number, x: number, options: RollOptions = {}): this {
    const [x0] = this.last;
    const t0 = this.end;
    const k = options.slowTo;
    if (k === undefined || k >= 1) return this.push(t, this.ground(x), { ease: options.ease });
    if (k <= 0) return this.push(t, this.ground(x), { ease: 'out' });
    // x(τ) = x0 + v0·τ − a·τ²/2, ending at speed k·v0 after T.
    const span = t - t0;
    const v0 = (2 * (x - x0)) / ((1 + k) * span);
    const a = (v0 * (1 - k)) / span;
    const pieces = Math.max(2, Math.round(span / 0.1));
    for (let i = 1; i <= pieces; i++) {
      const tau = (span * i) / pieces;
      this.push(t0 + tau, this.ground(i === pieces ? x : x0 + v0 * tau - (a * tau * tau) / 2), {});
    }
    return this;
  }

  /** Stays where it is until `t`. */
  hold(t: number): this {
    return this.push(t, this.last, {});
  }

  /** Vanishes now and reappears at `p` at `t` (a new ball from the basket). */
  hide(t: number, p: Point): this {
    return this.push(t, p, { hidden: true });
  }

  /** Closes the loop: back to the first key's position at the duration. */
  loop(how: 'at' | 'roll' | 'fly' = 'at', options: FlyOptions & RollOptions = {}): this {
    const first = this.keys[0];
    if (!first) throw new Error(`${this.kind}: nothing to loop yet`);
    const t = this.drill.duration;
    if (how === 'fly') return this.fly(t, [first.x, first.y], options);
    if (how === 'roll') return this.roll(t, first.x, options);
    return this.at(t, [first.x, first.y], options.ease);
  }

  /** The ball's position at `t`, as the app will draw it (the runtime's own sampler). */
  positionAt(t: number): Point {
    if (this.keys.length === 0) throw new Error(`${this.kind}: no keys yet`);
    const frame = ballFrameAt({ kind: this.kind, keys: this.keys }, t);
    return [frame.x, frame.y];
  }
}

// ─── Poses ──────────────────────────────────────────────────────────────

/**
 * Between two poses: s = 0 is `a`, 1 is `b` (for an anticipation or an
 * in-between). The racket's hand and layer are `a`'s.
 */
export function mix(a: Pose, b: Pose, s: number): Pose {
  const out: Pose = { ...a };
  for (const field of ['x', 'y', 'facing', ...BONE_ANGLES] as const)
    out[field] = a[field] + (b[field] - a[field]) * s;
  if (a.racket !== undefined && b.racket !== undefined)
    out.racket = a.racket + (b.racket - a.racket) * s;
  return out;
}

// ─── The ball report ────────────────────────────────────────────────────

/** How fast a segment starts and ends, m/s in animation time: [vx, vy]. */
function segmentVelocity(a: BallKey, b: BallKey): { start: Point; end: Point } {
  const span = b.t - a.t;
  const arc = a.arc ?? 0;
  // ds/du of each easing at the segment's two ends.
  const rate: Record<Ease, [number, number]> = {
    linear: [1, 1],
    in: [0, 2],
    out: [2, 0],
    inOut: [0, 0],
  };
  const [r0, r1] = rate[a.ease ?? 'linear'];
  const vx = (b.x - a.x) / span;
  const vy = (s: number) => (b.y - a.y + 4 * arc * (1 - 2 * s)) / span;
  return { start: [vx * r0, vy(0) * r0], end: [vx * r1, vy(1) * r1] };
}

const v2 = (v: Point) => `(${v[0].toFixed(2)}, ${v[1].toFixed(2)})`;

/**
 * A ball's segments and its velocity at every key, to check that the flight
 * looks physical: a bounce keeps 55–80 % of its vertical speed and turns it
 * up (e), a wall keeps 50–80 % of the horizontal speed, a roll slows.
 */
export function ballReport(anim: Animation): string[] {
  const lines: string[] = [];
  anim.balls.forEach((ball, i) => {
    const r = BALL_RADIUS[ball.kind];
    lines.push(`balls[${i}] ${ball.kind}`);
    const v = ball.keys.slice(0, -1).map((k, j) => segmentVelocity(k, ball.keys[j + 1]!));
    ball.keys.forEach((k, j) => {
      const inV = v[j - 1]?.end ?? v[v.length - 1]?.end;
      const outV = v[j]?.start ?? v[0]?.start;
      if (j === ball.keys.length - 1) return;
      const next = ball.keys[j + 1]!;
      const kind = k.hidden
        ? 'hidden'
        : (k.arc ?? 0) > 0
          ? `fly arc ${(k.arc ?? 0).toFixed(2)}`
          : Math.abs(k.y - r) < 1e-3 && Math.abs(next.y - r) < 1e-3
            ? 'roll'
            : 'line';
      let note = '';
      if (inV && outV && Math.abs(k.y - r) < 1e-3 && inV[1] < -0.05 && outV[1] > 0.05) {
        note = `  bounce: e = ${(outV[1] / -inV[1]).toFixed(2)}`;
      } else if (
        inV &&
        outV &&
        Math.sign(inV[0]) !== Math.sign(outV[0]) &&
        Math.abs(inV[0]) > 0.05 &&
        Math.abs(outV[0]) > 0.05
      ) {
        note = `  turn: |vx| ${Math.abs(inV[0]).toFixed(2)} → ${Math.abs(outV[0]).toFixed(2)} (×${(Math.abs(outV[0]) / Math.abs(inV[0])).toFixed(2)})`;
      }
      lines.push(
        `  ${k.t.toFixed(3)} → ${next.t.toFixed(3)} s  ${kind.padEnd(12)} (${k.x.toFixed(2)}, ${k.y.toFixed(2)}) → (${next.x.toFixed(2)}, ${next.y.toFixed(2)})  v in ${inV ? v2(inV) : '-'} out ${outV ? v2(outV) : '-'}${note}`,
      );
    });
  });
  return lines;
}

// ─── Foot skate ─────────────────────────────────────────────────────────

/**
 * Feet that slide while they bear weight. Keys interpolate ANGLES, so a foot
 * planted at the same spot in two keys can still drift between them when the
 * body moves a lot. Sampled 120 times a second, a foot is on the ground FLAT
 * (heel and toe down: its ankle is the reference), on its TOE or on its HEEL
 * (that point is the reference); while it stays in one of those, the
 * reference's horizontal travel is added up (a roll from heel to flat to toe
 * starts a new count, it is not a slide). A stance that travels more than
 * `tolerance` metres is reported; fix it with a key in the middle of it.
 */
export function footSkate(anim: Animation, tolerance = 0.01): string[] {
  const rate = 120;
  const samples = Math.round(anim.duration * rate);
  const down = RIG.sole + 0.004;
  const lines: string[] = [];
  anim.figures.forEach((_, f) => {
    for (const side of ['near', 'far'] as const) {
      let mode: 'flat' | 'toe' | 'heel' | null = null;
      let start = 0;
      let travel = 0;
      let previous = 0;
      const close = (t: number) => {
        if (mode !== null && travel > tolerance) {
          lines.push(
            `figures[${f}] ${side} foot slides ${(travel * 100).toFixed(1)} cm on its ${mode}, ${start.toFixed(2)}–${t.toFixed(2)} s`,
          );
        }
        mode = null;
        travel = 0;
      };
      for (let i = 0; i <= samples; i++) {
        const t = i / rate;
        const j = sampleAnimation(anim, t).figures[f]!.joints;
        const [heel, ankle, toe] =
          side === 'near'
            ? [j.nearHeel, j.nearAnkle, j.nearToe]
            : [j.farHeel, j.farAnkle, j.farToe];
        const now =
          heel[1] <= down && toe[1] <= down
            ? 'flat'
            : toe[1] <= down
              ? 'toe'
              : heel[1] <= down
                ? 'heel'
                : null;
        const x = now === 'flat' ? ankle[0] : now === 'toe' ? toe[0] : heel[0];
        if (now !== mode) {
          close(t);
          mode = now;
          start = t;
        } else if (now !== null) travel += Math.abs(x - previous);
        previous = x;
      }
      close(anim.duration);
    }
  });
  return lines;
}

// ─── Joints over time ───────────────────────────────────────────────────

/**
 * The joint limits (ik.ts `jointProblems`) and the arm notes (`armNotes`)
 * over the whole loop, sampled 30 times a second like the validator: one
 * line per joint and stretch of time, with its worst value, instead of one
 * per key (a `move` writes many). Problems are what a body cannot do; notes
 * are arms for the eye to judge.
 */
export function jointReport(anim: Animation): { problems: string[]; notes: string[] } {
  const rate = 30;
  const samples = Math.ceil(anim.duration * rate - 1e-9);
  const problems: string[] = [];
  const notes: string[] = [];
  const beyond = (r: JointReading) => Math.max(r.lo - r.value, r.value - r.hi);
  anim.figures.forEach((_, f) => {
    const runs = new Map<string, { from: number; to: number; worst: JointReading; arm: boolean }>();
    const close = (joint: string) => {
      const run = runs.get(joint)!;
      runs.delete(joint);
      const r = run.worst;
      const when =
        run.from === run.to
          ? `at ${run.from.toFixed(2)} s`
          : `${run.from.toFixed(2)}–${run.to.toFixed(2)} s`;
      const line = `figures[${f}] ${r.joint} reaches ${r.value.toFixed(0)}°, outside ${r.lo}…${r.hi}, ${when}`;
      (run.arm ? notes : problems).push(line);
    };
    for (let i = 0; i < samples; i++) {
      const t = i / rate;
      const key = sampleAnimation(anim, t).figures[f]!.key;
      const now = new Set<string>();
      const readings = [
        ...jointReadings(key).map((r) => ({ r, arm: false })),
        ...armReadings(key).map((r) => ({ r, arm: true })),
      ];
      for (const { r, arm } of readings) {
        if (!isOutside(r)) continue;
        now.add(r.joint);
        const run = runs.get(r.joint);
        if (!run) runs.set(r.joint, { from: t, to: t, worst: r, arm });
        else {
          run.to = t;
          if (beyond(r) > beyond(run.worst)) run.worst = r;
        }
      }
      for (const joint of [...runs.keys()]) if (!now.has(joint)) close(joint);
    }
    for (const joint of [...runs.keys()]) close(joint);
  });
  return { problems, notes };
}

// ─── Framing ────────────────────────────────────────────────────────────

/**
 * The widest view, metres, that keeps the figures readable on the app's card
 * (340 points wide): 9 m with one figure (6–8 m is better), 12 m with two.
 * The format allows 3–30 m; these are the authoring rule.
 */
export const VIEW_WIDTH = { one: 9, two: 12 } as const;

/**
 * A warning when the view is wider than the figures allow (VIEW_WIDTH), or
 * null: narrow it, compressing real distances, and say so in the drill's
 * header comment.
 */
export function framingWarning(anim: Animation): string | null {
  const width = anim.view[1] - anim.view[0];
  const two = anim.figures.length > 1;
  const most = two ? VIEW_WIDTH.two : VIEW_WIDTH.one;
  if (!(width > most + 1e-9)) return null;
  return `the view is ${Math.round(width * 100) / 100} m wide; at most ${most} m with ${two ? 'two figures' : 'one figure (6–8 m is better)'}, or the figures are too small on the card: narrow it, compress the real distances, and say so in the header comment`;
}

// ─── Speeds ─────────────────────────────────────────────────────────────

const BARS = ' ▁▂▃▄▅▆▇█';

/**
 * How fast the parts that carry a drill move, over the loop: one line each
 * for every figure's pelvis, near hand (or racket head) and both ankles, and
 * every ball, as a strip of bars (one per `step` seconds, the tallest bar
 * the line's top speed, written after it). A good strike is a ramp to a
 * peak at the contact; a stop is a gap; a jerk is a bar that jumps from its
 * neighbours. Speeds are in loop time (a drill slowed 2× shows half).
 */
export function speedReport(anim: Animation, step = 0.05): string[] {
  const rate = 120;
  const n = Math.round(anim.duration * rate);
  const frames = Array.from({ length: n + 1 }, (_, i) => sampleAnimation(anim, i / rate));
  const tracks: Array<{ name: string; at: (i: number) => Point | null }> = [];
  anim.figures.forEach((figure, f) => {
    const who = `figures[${f}]`;
    const joint = (pick: (j: ReturnType<typeof forwardKinematics>) => Point) => (i: number) =>
      pick(frames[i]!.figures[f]!.joints);
    tracks.push({ name: `${who} pelvis`, at: joint((j) => j.pelvis) });
    tracks.push(
      figure.racket
        ? { name: `${who} racket head`, at: joint((j) => j.racket!.head) }
        : { name: `${who} near hand`, at: joint((j) => j.nearHand) },
    );
    tracks.push({ name: `${who} near ankle`, at: joint((j) => j.nearAnkle) });
    tracks.push({ name: `${who} far ankle`, at: joint((j) => j.farAnkle) });
  });
  anim.balls.forEach((_, b) =>
    tracks.push({
      name: `balls[${b}]`,
      at: (i) => {
        const ball = frames[i]!.balls[b]!;
        return ball.visible ? [ball.x, ball.y] : null;
      },
    }),
  );
  const per = Math.max(1, Math.round(step * rate));
  const width = Math.max(...tracks.map((t) => t.name.length));
  return tracks.map(({ name, at }) => {
    const speeds: Array<number | null> = [];
    for (let i = 0; i + per <= n; i += per) {
      // The mean speed over the strip's step, from the samples inside it.
      let length = 0;
      let seen = true;
      for (let k = i; k < i + per; k++) {
        const p = at(k);
        const q = at(k + 1);
        if (!p || !q) seen = false;
        else length += Math.hypot(q[0] - p[0], q[1] - p[1]);
      }
      speeds.push(seen ? length / (per / rate) : null);
    }
    const top = Math.max(1e-9, ...speeds.map((v) => v ?? 0));
    const bars = speeds
      .map((v) => (v === null ? '·' : BARS[Math.round((v / top) * (BARS.length - 1))]))
      .join('');
    return `  ${name.padEnd(width)} ${bars} ${top.toFixed(1)} m/s`;
  });
}
