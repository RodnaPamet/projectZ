/**
 * tn-volley-volley: a volley-to-volley rally across the net, no bounce.
 *
 * The player (left, facing right) and the partner (right, facing left: a
 * right-hander, the racket in the far hand) stand in the middle of their
 * service boxes in the volley ready position, racket heads up. The ball goes
 * back and forth over the net without bouncing. Each volley is a short punch
 * with no backswing: the free hand lets go of the throat and stays in front
 * of the body, clear of the racket hand, the racket is set a little back at
 * the side, and it meets the ball in front at chest height, the racket head
 * above the wrist, the weight onto the front foot. The waiting player split
 * steps: loads, hops 7 cm off the balls of the feet with the top of the hop
 * on the other one's contact, then lands low and comes up ready.
 * Forehand volleys for both.
 *
 * The ball is a true parabola from one contact point to the other in one
 * loop second, 1 m above the net at its top. Slow motion 1.4, as the brief
 * asks: a volley every 0.71 s of real time, 6.6 m/s across the net, a soft
 * cooperative pace.
 *
 * The view is 7.6 m: each player 3.2 m from the net (the middle of the
 * service box, inside the text's 3–4 m; the brief says about 3.5), nothing
 * compressed. The poster is the player's volley with the partner in the air.
 */
import { type Point } from '../../../../src/lib/drills/motion';
import { armTo, groundFoot, jointsOf, racketTo, swapSides, sweetSpot, toeDown } from '../../ik';
import { G, drill, type FigureTrack, type MoveOptions, type Pose } from '../../kit';

const D = 4;
const SLOW = 1.4;
const NET = 0;
/** Each player's pelvis, 3.2 m from the net: the middle of the service box. */
const HOME = 3.2;

const d = drill({ duration: D, view: [-3.8, 3.8], surface: 'hard', slow: SLOW });
d.prop({ kind: 'net', x: NET });

function body(x: number, facing: 1 | -1, y: number, a: Partial<Pose>): Pose {
  return {
    x,
    y,
    facing,
    torso: 14,
    head: 6,
    nearUpperArm: 0,
    nearForearm: 90,
    farUpperArm: 20,
    farForearm: 100,
    nearThigh: 0,
    nearShin: 0,
    nearFoot: 90,
    farThigh: 0,
    farShin: 0,
    farFoot: 90,
    racket: 150,
    ...a,
  };
}

type Name = 'ready' | 'set' | 'contact' | 'follow' | 'load' | 'up' | 'touch' | 'sink';

/**
 * One volleyer's poses, built for the racket in the near hand at `x0`
 * facing `f`: near = the racket side and the back foot, far = the free side
 * and the front foot. The partner's are these facing left, swapped to the
 * far hand: a right-hander facing left.
 */
function volleyer(x0: number, f: 1 | -1): Record<Name, Pose> {
  const at = (dx: number) => x0 + f * dx;
  const P = (dx: number, y: number): Point => [at(dx), y];
  const BACK = -0.17;
  const FRONT = 0.22;
  const feet = (p: Pose, back = 82, front = 82) => {
    const q = toeDown(p, 'near', at(BACK + 0.17), back);
    return front >= 90
      ? groundFoot(q, 'far', at(FRONT))
      : toeDown(q, 'far', at(FRONT + 0.17), front);
  };
  const onThroat = (p: Pose) => armTo(p, 'far', jointsOf(p).racket!.throat);
  const held = (p: Pose, y = 1.56) => onThroat(racketTo(p, P(0.68, y), 150));

  const ready = held(feet(body(at(0), f, 0.8, {})));
  let set = feet(body(at(0), f, 0.795, { torso: 13, head: 7 }));
  // The free hand lets go of the throat and stays in front of the body for
  // balance, well clear of the racket hand: for the partner it is the arm
  // drawn in front, and on the grip it would read as a left-hander.
  set = armTo(racketTo(set, P(0.6, 1.48), 140), 'far', P(0.4, 1.0));
  let contact = feet(body(at(0.035), f, 0.795, { torso: 13, head: 9 }), 74, 90);
  contact = armTo(racketTo(contact, P(0.86, 1.34), 128), 'far', P(0.4, 0.95));
  let follow = feet(body(at(0.045), f, 0.795, { torso: 13, head: 9 }), 74, 90);
  follow = armTo(racketTo(follow, P(0.98, 1.27), 124), 'far', P(0.4, 0.94));
  // The split step: load, a small hop off the balls of the feet, touch
  // down, sink and come back up to ready.
  const load = held(feet(body(at(0), f, 0.765, { torso: 16 })), 1.52);
  let up = body(at(0), f, 0.86, { torso: 11, head: 4 });
  up = toeDown(up, 'near', at(BACK + 0.17), 68);
  up = toeDown(up, 'far', at(FRONT + 0.17), 68);
  up = held({ ...up, y: up.y + 0.07 }, 1.66);
  const touch = held(feet(body(at(0), f, 0.81, { torso: 12, head: 5 }), 74, 74), 1.6);
  const sink = held(feet(body(at(0), f, 0.765, { torso: 16, head: 6 }), 78, 78), 1.52);
  return { ready, set, contact, follow, load, up, touch, sink };
}

const mine = volleyer(-HOME, 1);
const theirs = Object.fromEntries(
  Object.entries(volleyer(HOME, -1)).map(([k, v]) => [k, swapSides(v)]),
) as Record<Name, Pose>;

/**
 * A volleyer's 2 s cycle from its own contact (phase 0): the punch, back to
 * ready, the split step while the other one volleys (phase 1), the set and
 * the next punch (phase 2). `null` holds the pose before.
 */
const CYCLE: Array<[number, Name | null, MoveOptions]> = [
  [0, 'contact', { keys: 1, ease: 'in' }],
  [0.14, 'follow', { keys: 1, ease: 'out' }],
  [0.42, 'ready', { keys: 2 }],
  [0.65, null, {}],
  [0.8, 'load', { keys: 1 }],
  [1.0, 'up', { keys: 2, lift: 0.03, ease: 'out' }],
  [1.15, 'touch', { keys: 2, lift: 0.03, ease: 'in' }],
  [1.26, 'sink', { keys: 1, ease: 'out' }],
  [1.45, 'ready', { keys: 1 }],
  [1.65, null, {}],
  [1.89, 'set', { keys: 1 }],
];

/** Writes a figure's loop: it starts at its phase `start` (a held ready) at t = 0. */
function play(fig: FigureTrack, poses: Record<Name, Pose>, start: number) {
  fig.at(0, poses.ready);
  const i0 = CYCLE.findIndex(([phi]) => Math.abs(phi - start) < 1e-9);
  if (i0 < 0) throw new Error(`no key at phase ${start}`);
  let t = 0;
  let i = i0;
  let phi = start;
  for (;;) {
    i = (i + 1) % CYCLE.length;
    const [next, name, options] = CYCLE[i]!;
    const dt = (next - phi + 2) % 2 || 2;
    t += dt;
    phi = next;
    if (t > D + 1e-9) throw new Error('cycle overran');
    if (name === null) fig.hold(t);
    else fig.move(t, poses[name], options);
    if (Math.abs(t - D) < 1e-9) break;
  }
}

// The player's contacts at T1 and T1 + 2, the partner's at T1 + 1 and T1 + 3:
// at t = 0 each is in a held ready of its cycle (phases 1.65 and 0.65).
const T1 = 0.35;
play(d.player({ racket: true }), mine, 2 - T1);
play(d.partner({ racket: true, racketHand: 'far' }), theirs, 1 - T1);

// ── The ball: contact to contact in 1 s, a true parabola over the net ──
const C1 = sweetSpot(mine.contact);
const C2 = sweetSpot(theirs.contact);
const b = d.ball('tennis');
const flight = (from: Point, to: Point, s: number): Point => {
  const g = G / (SLOW * SLOW);
  const vy = to[1] - from[1] + g / 2; // over 1 s
  return [from[0] + (to[0] - from[0]) * s, from[1] + vy * s - (g * s * s) / 2];
};
const P0 = flight(C2, C1, 1 - T1);
b.at(0, P0)
  .fly(T1, C1)
  .fly(T1 + 1, C2)
  .fly(T1 + 2, C1)
  .fly(T1 + 3, C2)
  .fly(D, P0);

d.cue(0, 0).cue(T1, 1);
d.poster(T1);

export default d.build();
