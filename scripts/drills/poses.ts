/**
 * THE POSE LIBRARY: canonical side-view poses for drill animations.
 *
 * Each pose is a function of the pelvis x (and options) that returns a key
 * without its time: `p.at(1.2, forehandContact(0.4))`. Feet that bear weight
 * are placed with the IK (scripts/drills/ik.ts) so they sit on the ground,
 * and hands that hold something are placed on it, so a pose reads like a
 * coaching pictogram: balanced, athletic, joint angles a body can make.
 *
 * Conventions (docs/drills.md): facing right by default, `facing: -1`
 * mirrors. Near = the side facing the camera, drawn in front. For a figure
 * facing right that is the RIGHT side, so a right-footed kick uses the near
 * leg and a right-handed racket is in the near hand. Every racket pose also
 * takes `racketHand: 'far'`: the same stroke seen from the other side, which
 * with `facing: -1` is the right-handed partner facing left (ik.ts
 * `swapSides`). A racket pose carries its hand (`racketHand`), and its layer
 * (`racketFront`) where that is not the hand's default or must not follow
 * the hand: the backhand's take-back and contact, the serve's drop.
 *
 * Feet: every pose puts its grounded feet a fixed distance from the pelvis.
 * `near` / `far` options move one to a world x instead (the ankle for a flat
 * foot, the toe for a raised heel, the heel for raised toes), which is how a
 * sequence keeps a planted foot still while the body moves over it:
 * `passPlant(0.8)` then `passContact(0.86, { far: plantedX })`.
 *
 * Contacts: the kick poses put the striking foot where a ball on the ground
 * is struck; ik.ts `ballAt(pose, 'near', 'inside')` says where that ball is.
 * The racket poses put the racket head where the ball is met; `sweetSpot`.
 */
import {
  RIG,
  down,
  type BallKind,
  type Point,
  type RacketHand,
  type Role,
} from '../../src/lib/drills/motion';

import {
  ankle,
  armTo,
  ballAt,
  footToBall,
  groundFoot,
  heelDown,
  jointsOf,
  legTo,
  racketTo,
  swapSides,
  sweetSpot,
  toeDown,
  type Pose,
  type Side,
} from './ik';

export interface PoseOptions {
  /** +1 (default) faces right, −1 faces left. */
  facing?: 1 | -1;
  /** World x of the near foot's ground point, instead of the pose's own. */
  near?: number;
  /** World x of the far foot's ground point, instead of the pose's own. */
  far?: number;
}

/** A ground ball for the football poses that touch one: its centre. */
export interface BallOption {
  ball?: Point;
}

/** The racket poses' options: the hand that holds it (default near). */
export interface RacketOptions extends PoseOptions {
  /**
   * `far` for the right-handed partner facing left (pass `facing: -1` too),
   * or a left-hander facing right. `near` and `far` still name the feet as
   * the camera sees them.
   */
  racketHand?: RacketHand;
}

const FOOTBALL_R = 0.11;

function body(x: number, y: number, o: PoseOptions, angles: Partial<Pose>): Pose {
  return {
    x,
    y,
    facing: o.facing ?? 1,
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
    ...angles,
  };
}

/** The world x `dx` metres in front of the pelvis. */
const ahead = (p: Pose, dx: number) => p.x + p.facing * dx;
/** A world point `dx` in front of the pelvis at height y. */
const point = (p: Pose, dx: number, y: number): Point => [ahead(p, dx), y];

/** A flat foot `dx` in front of the pelvis (or at the option's x). */
function flat(p: Pose, side: Side, dx: number, o: PoseOptions, foot = 90): Pose {
  return groundFoot(p, side, o[side] ?? ahead(p, dx), { foot });
}
/** The toe on the ground `dx` in front of the pelvis, the heel up (foot < 90). */
function onToe(p: Pose, side: Side, dx: number, foot: number, o: PoseOptions): Pose {
  return toeDown(p, side, o[side] ?? ahead(p, dx), foot);
}
/** The heel on the ground `dx` in front of the pelvis, the toes up (foot > 90). */
function onHeel(p: Pose, side: Side, dx: number, foot: number, o: PoseOptions): Pose {
  return heelDown(p, side, o[side] ?? ahead(p, dx), foot);
}

/**
 * The near hand on the racket's grip at `grip`, the far hand `along` up the
 * handle (a near-hand pose, before `held` turns it for the far hand).
 */
function bothHands(p: Pose, grip: Point, racket: number, along: number): Pose {
  const d = down(racket);
  const near = armTo({ ...p, racket }, 'near', grip);
  return armTo(near, 'far', [grip[0] + p.facing * along * d[0], grip[1] + along * d[1]]);
}

/**
 * A racket pose in the hand `o.racketHand` names. Every stroke below is
 * written once, for the near hand (a right-hander facing right); for the far
 * hand it is built with the feet options swapped and then `swapSides`d, so
 * the caller's `near` and `far` still name the feet the camera sees as near
 * and far. The swap flips the racket's layer, which is right for a racket on
 * one side of the body; a pose whose layer is about the front and the back
 * of the body (the serve's drop) sets it again after.
 */
function held(o: RacketOptions, build: (o: PoseOptions) => Pose): Pose {
  if (o.racketHand !== 'far') return { ...build(o), racketHand: 'near' };
  return swapSides({ ...build({ ...o, near: o.far, far: o.near }), racketHand: 'near' });
}

// ═══ Everyday ═══════════════════════════════════════════════════════════

/** Standing tall, arms relaxed, feet a little apart. */
export function stand(x: number, o: PoseOptions = {}): Pose {
  let p = body(x, 0.9, o, {
    torso: 2,
    head: 0,
    nearUpperArm: 10,
    nearForearm: 18,
    farUpperArm: -8,
    farForearm: 4,
  });
  p = flat(p, 'near', 0.07, o);
  return flat(p, 'far', -0.05, o);
}

/** Athletic ready stance: knees and hips bent, chest over the knees, hands in front. */
export function ready(x: number, o: PoseOptions = {}): Pose {
  let p = body(x, 0.8, o, {
    torso: 22,
    head: 6,
    nearUpperArm: 22,
    nearForearm: 82,
    farUpperArm: 12,
    farForearm: 74,
  });
  p = flat(p, 'near', 0.14, o);
  return flat(p, 'far', -0.1, o);
}

/**
 * A run, four phases: 0 the near foot lands ahead, 1 the body passes over it
 * (far knee driving through), 2 and 3 the same on the far side. The stance
 * foot stays put while the pelvis moves RUN_STANCE forward from phase 0 to 1
 * (and 2 to 3); between 1 and 2 the runner flies.
 */
export const RUN_STANCE = 0.3;

export function run(x: number, phase: 0 | 1 | 2 | 3, o: PoseOptions = {}): Pose {
  const [lead, trail]: [Side, Side] = phase < 2 ? ['near', 'far'] : ['far', 'near'];
  const arms = (leadArm: [number, number], trailArm: [number, number]) =>
    lead === 'near'
      ? {
          nearUpperArm: trailArm[0],
          nearForearm: trailArm[1],
          farUpperArm: leadArm[0],
          farForearm: leadArm[1],
        }
      : {
          nearUpperArm: leadArm[0],
          nearForearm: leadArm[1],
          farUpperArm: trailArm[0],
          farForearm: trailArm[1],
        };
  if (phase % 2 === 0) {
    // Contact: the lead foot lands under the knee, ahead of the hips; the
    // trail leg has just pushed off and folds behind.
    let p = body(x, 0.855, o, {
      torso: 10,
      head: 4,
      // The arm opposite the lead leg swings forward.
      ...arms([38, 112], [-40, 42]),
      [`${trail}Thigh`]: -24,
      [`${trail}Shin`]: -100,
    });
    // Just off the toe: the trailing foot still pointed.
    p = ankle(p, trail, 48);
    return flat(p, lead, RUN_STANCE - 0.02, o, 96);
  }
  // Mid-stance: the body over the planted foot, the swing knee driving through.
  let p = body(x, 0.835, o, {
    torso: 12,
    head: 4,
    ...arms([6, 86], [-6, 74]),
    [`${trail}Thigh`]: 36,
    [`${trail}Shin`]: -44,
  });
  p = ankle(p, trail, 88);
  return flat(p, lead, -0.02, o);
}

/**
 * A walk, four phases: 0 the near heel strikes ahead with the far toe still
 * behind, 1 the body over the near foot (far leg swinging), 2 and 3 the same
 * on the far side. The stance foot stays put while the pelvis moves
 * WALK_STANCE forward from 0 to 1.
 */
export const WALK_STANCE = 0.31;

export function walk(x: number, phase: 0 | 1 | 2 | 3, o: PoseOptions = {}): Pose {
  const [lead, trail]: [Side, Side] = phase < 2 ? ['near', 'far'] : ['far', 'near'];
  const swing = (forward: number, back: number) =>
    lead === 'near'
      ? {
          nearUpperArm: back,
          nearForearm: back + 14,
          farUpperArm: forward,
          farForearm: forward + 22,
        }
      : {
          nearUpperArm: forward,
          nearForearm: forward + 22,
          farUpperArm: back,
          farForearm: back + 14,
        };
  if (phase % 2 === 0) {
    let p = body(x, 0.86, o, { torso: 3, head: 0, ...swing(18, -16) });
    p = onHeel(p, lead, WALK_STANCE - 0.05, 108, o);
    return onToe(p, trail, -0.3, 58, o);
  }
  let p = body(x, 0.905, o, {
    torso: 3,
    head: 0,
    ...swing(2, -2),
    [`${trail}Thigh`]: 16,
    [`${trail}Shin`]: -14,
  });
  p = ankle(p, trail, 100);
  return flat(p, lead, 0, o);
}

// ═══ Football: passing and shooting (right-footed: the near leg) ═════════

/**
 * Inside-of-the-foot pass, four keys. The standing (far) foot lands beside
 * the ball and stays; the passing (near) leg swings short and compact with
 * the ankle locked, toes up (foot 110–115: a side view cannot show the foot
 * turned out, so the toes pass behind the ball). To keep the standing foot
 * still, move the pelvis +0.02 from plant to contact and +0.06 more to the
 * follow-through, or pass `far` with its world x.
 */
export function passPrep(x: number, o: PoseOptions = {}): Pose {
  // The last step: the standing foot reaches for its spot, heel first.
  let p = body(x, 0.87, o, {
    torso: 8,
    head: 18,
    nearUpperArm: -22,
    nearForearm: 8,
    farUpperArm: 26,
    farForearm: 62,
    farThigh: 28,
    farShin: 6,
    farFoot: 104,
  });
  return onToe(p, 'near', -0.3, 56, o);
}

export function passPlant(x: number, o: PoseOptions = {}): Pose {
  // Standing foot flat beside the ball; the passing leg cocked back, short,
  // the ankle already locked toes-up.
  let p = body(x, 0.855, o, {
    torso: 12,
    head: 26,
    nearUpperArm: -30,
    nearForearm: -6,
    farUpperArm: 44,
    farForearm: 76,
    nearThigh: -18,
    nearShin: -62,
  });
  p = ankle(p, 'near', 106);
  return flat(p, 'far', 0.16, o);
}

export function passContact(x: number, o: PoseOptions & BallOption = {}): Pose {
  // The foot meets the ball through its middle, ankle at the ball's height
  // just in front of the hip, beside the standing foot; chest over the ball,
  // eyes on it, arms out for balance.
  let p = body(x, 0.89, o, {
    torso: 15,
    head: 30,
    nearUpperArm: -38,
    nearForearm: -14,
    farUpperArm: 56,
    farForearm: 86,
    nearThigh: 20,
    nearShin: -20,
  });
  p = flat(p, 'far', 0.14, o);
  const ball = o.ball ?? point(p, 0.04 + 0.05 + FOOTBALL_R, FOOTBALL_R);
  p = footToBall(p, 'near', 'inside', ball);
  return ankle(p, 'near', 106);
}

export function passFollow(x: number, o: PoseOptions = {}): Pose {
  // A short, low follow-through along the line of the pass, ankle still locked.
  let p = body(x, 0.87, o, {
    torso: 11,
    head: 22,
    nearUpperArm: -20,
    nearForearm: 6,
    farUpperArm: 42,
    farForearm: 72,
  });
  p = flat(p, 'far', 0.08, o);
  p = legTo(p, 'near', point(p, 0.4, 0.14));
  return ankle(p, 'near', 102);
}

/**
 * Laces drive (instep kick), four keys: approach, plant with the leg cocked
 * high behind, contact with the foot pointed and the knee over the ball,
 * a high follow-through. The standing foot stays when the pelvis moves +0.06
 * from plant to contact and +0.12 more to the follow-through.
 */
export function drivePrep(x: number, o: PoseOptions = {}): Pose {
  let p = body(x, 0.86, o, {
    torso: 6,
    head: 14,
    nearUpperArm: -34,
    nearForearm: 0,
    farUpperArm: 44,
    farForearm: 80,
    farThigh: 34,
    farShin: 10,
    farFoot: 102,
  });
  return onToe(p, 'near', -0.36, 46, o);
}

export function drivePlant(x: number, o: PoseOptions = {}): Pose {
  let p = body(x, 0.83, o, {
    torso: 2,
    head: 18,
    nearUpperArm: -46,
    nearForearm: -24,
    farUpperArm: 76,
    farForearm: 100,
    nearThigh: -32,
    nearShin: -116,
  });
  p = ankle(p, 'near', 34);
  return flat(p, 'far', 0.02, o);
}

export function driveContact(x: number, o: PoseOptions & BallOption = {}): Pose {
  let p = body(x, 0.84, o, {
    torso: 9,
    head: 20,
    nearUpperArm: -50,
    nearForearm: -30,
    farUpperArm: 70,
    farForearm: 94,
    nearThigh: 10,
    nearShin: -2,
    nearFoot: 22,
  });
  p = flat(p, 'far', -0.04, o);
  if (o.ball) return footToBall(p, 'near', 'laces', o.ball);
  // The pointed toe skims the grass, 0.03 up. The rig's foot is thick, so the
  // laces meet the ball a little above its resting height (ballAt says
  // where, ≈ 0.13): the strike pinches it up.
  const d = down(22);
  return legTo(p, 'near', [ahead(p, 0.1 - RIG.toe * d[0]), 0.03 - RIG.toe * d[1]]);
}

export function driveFollow(x: number, o: PoseOptions = {}): Pose {
  let p = body(x, 0.86, o, {
    torso: 4,
    head: 10,
    nearUpperArm: -20,
    nearForearm: 10,
    farUpperArm: 40,
    farForearm: 72,
    nearThigh: 74,
    nearShin: 52,
  });
  p = ankle(p, 'near', 40);
  return flat(p, 'far', -0.16, o);
}

// ═══ Football: touches ═══════════════════════════════════════════════════

/**
 * Sole tap: the near sole on top of a ball in front, the standing leg soft,
 * arms in a running carriage. Alternate with `{ facing }` unchanged and the
 * legs' roles swapped by `soleTap(x, { side: 'far' })`.
 */
export function soleTap(x: number, o: PoseOptions & BallOption & { side?: Side } = {}): Pose {
  const tap = o.side ?? 'near';
  const stand: Side = tap === 'near' ? 'far' : 'near';
  let p = body(x, 0.87, o, {
    torso: 6,
    head: 24,
    nearUpperArm: tap === 'near' ? -16 : 18,
    nearForearm: tap === 'near' ? 62 : 94,
    farUpperArm: tap === 'near' ? 18 : -16,
    farForearm: tap === 'near' ? 94 : 62,
    [`${tap}Foot`]: 84,
  });
  p = flat(p, stand, -0.05, o);
  const ball = o.ball ?? point(p, 0.3, FOOTBALL_R);
  return footToBall(p, tap, 'sole', ball);
}

/** Juggling touch: the near foot under the ball at shin height, laces up, ankle locked. */
export function juggle(x: number, o: PoseOptions = {}): Pose {
  let p = body(x, 0.88, o, {
    torso: 3,
    head: 26,
    nearUpperArm: 28,
    nearForearm: 62,
    farUpperArm: 22,
    farForearm: 70,
    nearFoot: 96,
  });
  p = flat(p, 'far', -0.04, o);
  return legTo(p, 'near', point(p, 0.36, 0.22));
}

/** Thigh touch: the near thigh level, the shin hanging, the ball on the thigh. */
export function thighTouch(x: number, o: PoseOptions = {}): Pose {
  const p = body(x, 0.89, o, {
    torso: -4,
    head: 22,
    nearUpperArm: 40,
    nearForearm: 72,
    farUpperArm: 30,
    farForearm: 84,
    nearThigh: 86,
    nearShin: -4,
    nearFoot: 62,
  });
  return flat(p, 'far', 0.0, o);
}

/**
 * Receiving a ground ball with the inside of the foot: `give` 0 meets the
 * ball in front, 1 has drawn it back under the body (the cushion).
 */
export function cushion(x: number, o: PoseOptions & { give?: number } = {}): Pose {
  const give = o.give ?? 0;
  let p = body(x, 0.86, o, {
    torso: 10,
    head: 24,
    nearUpperArm: -14,
    nearForearm: 26,
    farUpperArm: 30,
    farForearm: 64,
  });
  p = flat(p, 'far', -0.04, o);
  p = legTo(p, 'near', point(p, 0.24 - 0.18 * give, FOOTBALL_R + 0.005));
  // The ankle stays locked toes-up while the foot gives.
  return ankle(p, 'near', 108);
}

/** Throw-in, back arch: the ball behind the head in both hands, both feet down. */
export function throwInArch(x: number, o: PoseOptions = {}): Pose {
  let p = body(x, 0.85, o, { torso: -16, head: -10, nearUpperArm: 160, farUpperArm: 156 });
  p = flat(p, 'near', 0.24, o);
  p = onToe(p, 'far', -0.3, 52, o);
  p = armTo(p, 'near', point(p, -0.24, 1.66));
  return armTo(p, 'far', point(p, -0.28, 1.64));
}

/** Throw-in, release: arms through over the head, chest forward, back toe dragging. */
export function throwInRelease(x: number, o: PoseOptions = {}): Pose {
  let p = body(x, 0.84, o, { torso: 18, head: 6, nearUpperArm: 150, farUpperArm: 146 });
  p = flat(p, 'near', 0.18, o);
  p = onToe(p, 'far', -0.4, 40, o);
  p = armTo(p, 'near', point(p, 0.5, 1.72));
  return armTo(p, 'far', point(p, 0.46, 1.7));
}

// ═══ Tennis (right-handed; `racketHand: 'far'` for the partner) ═══════════
//
// Each racket pose is written for the near hand and wrapped in `held`, so
// `forehandContact(9, { facing: -1, racketHand: 'far' })` is the right-handed
// partner's forehand: the same stroke with the racket arm on the far side,
// drawn behind (its layer flips with the hand).

/** Ready position: knees bent, racket in front, the free hand on its throat. */
export function tennisReady(x: number, o: RacketOptions = {}): Pose {
  return held(o, (o) => {
    let p = body(x, 0.8, o, { torso: 16, head: 4, nearUpperArm: 14, farUpperArm: 16 });
    p = flat(p, 'near', 0.08, o);
    p = flat(p, 'far', -0.06, o);
    return bothHands(p, point(p, 0.34, 0.98), 128, 0.24);
  });
}

/** Split step in the air: a small hop on the balls of the feet, racket ready. */
export function splitUp(x: number, o: RacketOptions = {}): Pose {
  return held(o, (o) => {
    const p = body(x, 0.96, o, {
      torso: 10,
      head: 4,
      nearUpperArm: 14,
      farUpperArm: 16,
      nearThigh: 6,
      nearShin: -4,
      nearFoot: 78,
      farThigh: -2,
      farShin: -10,
      farFoot: 78,
    });
    return bothHands(p, point(p, 0.32, 1.06), 130, 0.24);
  });
}

/** Split step landing: wide, low, balanced, ready to push either way. */
export function splitLand(x: number, o: RacketOptions = {}): Pose {
  return held(o, (o) => {
    let p = body(x, 0.76, o, { torso: 18, head: 6, nearUpperArm: 16, farUpperArm: 16 });
    // On the balls of both feet, heels just up.
    p = onToe(p, 'near', 0.28, 76, o);
    p = onToe(p, 'far', 0.0, 76, o);
    return bothHands(p, point(p, 0.34, 0.94), 126, 0.24);
  });
}

/**
 * Unit turn: shoulders turn, the racket goes back with both hands until the
 * free hand lets go and points at the ball; weight onto the back foot.
 */
export function unitTurn(x: number, o: RacketOptions = {}): Pose {
  return held(o, (o) => {
    let p = body(x, 0.8, o, { torso: 10, head: 4, nearUpperArm: -20, farUpperArm: 60 });
    p = flat(p, 'near', -0.12, o);
    p = flat(p, 'far', 0.16, o);
    p = racketTo(p, point(p, -0.36, 1.48), 196);
    return armTo(p, 'far', point(p, 0.42, 1.22));
  });
}

/** Forehand take-back: racket back and LOW (head below the ball), the free arm pointing at it. */
export function forehandBack(x: number, o: RacketOptions = {}): Pose {
  return held(o, (o) => {
    let p = body(x, 0.79, o, { torso: 10, head: 6, nearUpperArm: -40, farUpperArm: 70 });
    // Weight loaded on the back foot, under the hips; the front foot stepping in.
    p = flat(p, 'near', -0.06, o);
    p = flat(p, 'far', 0.42, o);
    p = racketTo(p, point(p, -0.72, 0.64), -52);
    return armTo(p, 'far', point(p, 0.44, 1.2));
  });
}

/** Forehand contact: in front of the front foot at waist height, arm long, back heel up. */
export function forehandContact(x: number, o: RacketOptions = {}): Pose {
  return held(o, (o) => {
    let p = body(x, 0.82, o, { torso: 6, head: 12, nearUpperArm: 30, farUpperArm: 30 });
    p = onToe(p, 'near', -0.28, 58, o);
    p = flat(p, 'far', 0.28, o);
    p = racketTo(p, point(p, 0.86, 0.96), 94);
    return armTo(p, 'far', point(p, 0.24, 1.18));
  });
}

/** Forehand finish: over the other shoulder, back foot up on its toe. */
export function forehandFinish(x: number, o: RacketOptions = {}): Pose {
  return held(o, (o) => {
    let p = body(x, 0.86, o, { torso: 4, head: 6, nearUpperArm: 120, farUpperArm: 40 });
    p = onToe(p, 'near', -0.2, 40, o);
    p = flat(p, 'far', 0.28, o);
    p = racketTo(p, point(p, -0.31, 1.85), 222);
    return armTo(p, 'far', point(p, 0.12, 1.2));
  });
}

/**
 * Two-handed backhand, take-back: both arms long, both hands on the grip low
 * by the back hip, the racket head up and back BEHIND the body
 * (`racketFront: false`: the backhand side is the far side), weight on the
 * back (far) foot, the front (near) foot stepping in. Moving on to
 * `backhandContact`, the racket comes to the front at the contact (the
 * default `layerAt`), where it is clear of the body.
 */
export function backhandBack(x: number, o: RacketOptions = {}): Pose {
  return held(o, (o) => {
    let p = body(x, 0.79, o, {
      torso: 15,
      head: 8,
      nearUpperArm: -40,
      farUpperArm: -44,
      racketFront: false,
    });
    p = flat(p, 'near', 0.42, o);
    p = flat(p, 'far', -0.06, o);
    return bothHands(p, point(p, -0.28, 0.88), -150, 0.09);
  });
}

/**
 * Two-handed backhand, contact: in front of the front foot, both arms long,
 * back heel up. The racket is in front for either hand (`racketFront: true`):
 * out in front of the body it hides nothing, the contact reads best crisp,
 * and both hands hold it, one of them the near one.
 */
export function backhandContact(x: number, o: RacketOptions = {}): Pose {
  const pose = held(o, (o) => {
    let p = body(x, 0.82, o, { torso: 6, head: 12, nearUpperArm: 30, farUpperArm: 30 });
    p = flat(p, 'near', 0.28, o);
    p = onToe(p, 'far', -0.28, 58, o);
    return bothHands(p, point(p, 0.36, 0.98), 94, 0.09);
  });
  return { ...pose, racketFront: true };
}

/** Two-handed backhand, finish: both hands high by the near shoulder, the racket over it. */
export function backhandFinish(x: number, o: RacketOptions = {}): Pose {
  return held(o, (o) => {
    let p = body(x, 0.86, o, { torso: 3, head: 5, nearUpperArm: 120, farUpperArm: 118 });
    p = flat(p, 'near', 0.28, o);
    p = onToe(p, 'far', -0.2, 40, o);
    return bothHands(p, point(p, 0.04, 1.5), 222, 0.09);
  });
}

/** Serve stance: side-on, front (far) foot forward, the ball in the free hand on the racket's throat. */
export function serveStance(x: number, o: RacketOptions = {}): Pose {
  return held(o, (o) => {
    let p = body(x, 0.85, o, { torso: 4, head: 2, nearUpperArm: 20, farUpperArm: 20 });
    p = flat(p, 'far', 0.24, o);
    p = flat(p, 'near', -0.24, o);
    return bothHands(p, point(p, 0.3, 1.04), 118, 0.27);
  });
}

/**
 * Serve trophy: knees bent, back arched, the toss arm straight up, the
 * racket arm's elbow back at shoulder height with the racket up.
 */
export function serveTrophy(x: number, o: RacketOptions = {}): Pose {
  return held(o, (o) => {
    const p = body(x, 0.81, o, {
      torso: -10,
      head: -26,
      nearUpperArm: -98,
      nearForearm: 176,
      racket: 192,
      farUpperArm: 168,
      farForearm: 172,
    });
    return onToe(flat(p, 'far', 0.26, o), 'near', -0.02, 62, o);
  });
}

/**
 * Racket drop: the legs drive up, the elbow lifts high, and the racket hangs
 * down BEHIND THE BACK (`racketFront: false`, for either hand: behind the
 * back is not a side of the body, so it does not flip with the hand), its
 * head by the hips: the moment before it swings up to the ball. From the
 * trophy it turns on past horizontal-back (192 → 365); move into it with
 * `layerAt: 0`, so the racket goes behind as it leaves the trophy, clear of
 * the body, and comes to the front at the contact.
 */
export function serveDrop(x: number, o: RacketOptions = {}): Pose {
  const pose = held(o, (o) => {
    const p = body(x, 0.86, o, {
      torso: -6,
      head: -20,
      // The elbow high in front of the head, the hand behind it at the neck.
      nearUpperArm: 160,
      nearForearm: 310,
      racket: 365,
      farUpperArm: 118,
      farForearm: 106,
    });
    return onToe(flat(p, 'far', 0.24, o), 'near', -0.02, 44, o);
  });
  return { ...pose, racketFront: false };
}

/** Serve contact: fully stretched up and into the court, off the ground. */
export function serveContact(x: number, o: RacketOptions = {}): Pose {
  return held(o, (o) =>
    body(x, 1.05, o, {
      torso: 12,
      head: -8,
      nearUpperArm: 174,
      nearForearm: 178,
      racket: 172,
      farUpperArm: 34,
      farForearm: 100,
      nearThigh: -8,
      nearShin: -12,
      nearFoot: 46,
      farThigh: 4,
      farShin: -2,
      farFoot: 56,
    }),
  );
}

/** Serve finish: landed on the front foot inside the court, racket across the body. */
export function serveFinish(x: number, o: RacketOptions = {}): Pose {
  return held(o, (o) => {
    let p = body(x, 0.8, o, {
      torso: 30,
      head: 16,
      nearUpperArm: 30,
      nearForearm: 26,
      racket: -24,
      farUpperArm: -24,
      farForearm: 16,
      nearThigh: -36,
      nearShin: -84,
    });
    p = ankle(p, 'near', 50);
    return flat(p, 'far', 0.14, o);
  });
}

/** Volley ready: closer to the net, racket up in front at chest height. */
export function volleyReady(x: number, o: RacketOptions = {}): Pose {
  return held(o, (o) => {
    let p = body(x, 0.8, o, { torso: 14, head: 4, nearUpperArm: 20, farUpperArm: 22 });
    p = flat(p, 'near', 0.08, o);
    p = flat(p, 'far', -0.06, o);
    return bothHands(p, point(p, 0.34, 1.12), 148, 0.24);
  });
}

/**
 * Volley punch: a short block forward with a step of the front foot, racket
 * head above the wrist, the free hand out in front of the chest for balance.
 */
export function volleyPunch(x: number, o: RacketOptions = {}): Pose {
  return held(o, (o) => {
    let p = body(x, 0.8, o, { torso: 12, head: 8, nearUpperArm: 30, farUpperArm: 44 });
    p = flat(p, 'near', -0.1, o);
    p = flat(p, 'far', 0.34, o);
    p = racketTo(p, point(p, 0.78, 1.42), 146);
    return armTo(p, 'far', point(p, 0.36, 1.12));
  });
}

/** Overhead: side-on, the free hand pointing up at the ball, racket up behind the head. */
export function overhead(x: number, o: RacketOptions = {}): Pose {
  return held(o, (o) => {
    const p = body(x, 0.86, o, {
      torso: -6,
      head: -28,
      nearUpperArm: -96,
      nearForearm: 176,
      racket: 196,
      farUpperArm: 160,
      farForearm: 164,
    });
    return flat(flat(p, 'near', -0.2, o), 'far', 0.22, o);
  });
}

// ═══ The catalogue (the --poses sheet and the README) ════════════════════

export interface CatalogueEntry {
  name: string;
  /** How the sheet draws it: the far-hand poses as the partner, facing left. */
  role: Role;
  racket: boolean;
  pose: Pose;
  /** A ball where the pose touches one. */
  ball?: { kind: BallKind; at: Point };
}

/**
 * Every pose of the library at x = 0 with its ball where it has one, for the
 * pose sheet: the player's facing right, and the racket poses again in the far
 * hand facing left (named `… far`), as the right-handed partner.
 */
export function catalogue(): CatalogueEntry[] {
  const f = (name: string, pose: Pose, at?: Point): CatalogueEntry => ({
    name,
    role: 'player',
    racket: false,
    pose,
    ...(at ? { ball: { kind: 'football' as const, at } } : {}),
  });
  const t = (name: string, pose: Pose, at?: Point): CatalogueEntry => ({
    name,
    role: pose.racketHand === 'far' ? 'partner' : 'player',
    racket: true,
    pose,
    ...(at ? { ball: { kind: 'tennis' as const, at } } : {}),
  });
  const inHand = (pose: Pose): Point => {
    const j = jointsOf(pose);
    const hand = pose.racketHand === 'far' ? j.nearHand : j.farHand;
    return [hand[0], hand[1] + RIG.handRadius + 0.03];
  };
  const between = (pose: Pose): Point => {
    const j = jointsOf(pose);
    return [(j.nearHand[0] + j.farHand[0]) / 2, (j.nearHand[1] + j.farHand[1]) / 2 + 0.06];
  };
  const pc = passContact(0);
  const dc = driveContact(0);
  const st = soleTap(0);
  const ju = juggle(0);
  const th = thighTouch(0);
  const cu = cushion(0);
  const ta = throwInArch(0);
  const tr = throwInRelease(0);
  const ss = serveStance(0);
  const fc = forehandContact(0);
  const bc = backhandContact(0);
  const sc = serveContact(0);
  const vp = volleyPunch(0);
  const far = { facing: -1, racketHand: 'far' } as const;
  const fcFar = forehandContact(0, far);
  const bcFar = backhandContact(0, far);
  const vpFar = volleyPunch(0, far);
  return [
    f('stand', stand(0)),
    f('ready', ready(0)),
    f('run 0', run(0, 0)),
    f('run 1', run(0, 1)),
    f('run 2', run(0, 2)),
    f('run 3', run(0, 3)),
    f('walk 0', walk(0, 0)),
    f('walk 1', walk(0, 1)),
    f('walk 2', walk(0, 2)),
    f('walk 3', walk(0, 3)),
    f('passPrep', passPrep(0)),
    f('passPlant', passPlant(0)),
    f('passContact', pc, ballAt(pc, 'near', 'inside')),
    f('passFollow', passFollow(0)),
    f('drivePrep', drivePrep(0)),
    f('drivePlant', drivePlant(0)),
    f('driveContact', dc, ballAt(dc, 'near', 'laces')),
    f('driveFollow', driveFollow(0)),
    f('soleTap', st, ballAt(st, 'near', 'sole')),
    f('juggle', ju, ballAt(ju, 'near', 'laces')),
    f('thighTouch', th, ballAt(th, 'near', 'thigh')),
    f('cushion 0', cu, ballAt(cu, 'near', 'inside')),
    f('cushion 1', cushion(0, { give: 1 })),
    f('throwInArch', ta, between(ta)),
    f('throwInRelease', tr, between(tr)),
    t('tennisReady', tennisReady(0)),
    t('splitUp', splitUp(0)),
    t('splitLand', splitLand(0)),
    t('unitTurn', unitTurn(0)),
    t('forehandBack', forehandBack(0)),
    t('forehandContact', fc, sweetSpot(fc)),
    t('forehandFinish', forehandFinish(0)),
    t('backhandBack', backhandBack(0)),
    t('backhandContact', bc, sweetSpot(bc)),
    t('backhandFinish', backhandFinish(0)),
    t('serveStance', ss, inHand(ss)),
    t('serveTrophy', serveTrophy(0)),
    t('serveDrop', serveDrop(0)),
    t('serveContact', sc, sweetSpot(sc)),
    t('serveFinish', serveFinish(0)),
    t('volleyReady', volleyReady(0)),
    t('volleyPunch', vp, sweetSpot(vp)),
    t('overhead', overhead(0)),
    t('tennisReady far', tennisReady(0, far)),
    t('splitLand far', splitLand(0, far)),
    t('forehandBack far', forehandBack(0, far)),
    t('forehandContact far', fcFar, sweetSpot(fcFar)),
    t('forehandFinish far', forehandFinish(0, far)),
    t('backhandBack far', backhandBack(0, far)),
    t('backhandContact far', bcFar, sweetSpot(bcFar)),
    t('backhandFinish far', backhandFinish(0, far)),
    t('volleyReady far', volleyReady(0, far)),
    t('volleyPunch far', vpFar, sweetSpot(vpFar)),
    t('overhead far', overhead(0, far)),
  ];
}
