/**
 * tn-wall-volley: forehand volleys against a wall, the ball never bouncing.
 *
 * The player faces right, 3 m from the wall, in the volley ready position:
 * on the balls of the feet, knees bent, the racket head up in front of the
 * chest, the free hand on its throat. As the ball comes back off the wall
 * the free hand lets go and stays in front of the body, clear of the racket
 * hand, and the racket is set a little back at the side, no
 * backswing; a short punch meets the ball in front of the body at chest
 * height, the racket head above the wrist, the weight onto the front foot;
 * the racket stops short and comes back to ready, and the knees give a
 * little as the ball meets the wall. Four volleys a loop, all forehands:
 * step 3 of the text starts with forehands only.
 *
 * The ball is solved, not drawn: from the contact to the wall, which keeps
 * 72 % of its speed, and back through the very same contact point one loop
 * second later. The wall turns only its horizontal speed, so its height is
 * one parabola: it meets the wall 1.95 m up, peaks just after and drops back
 * to chest height, never near the ground. Slow motion 1.4, as the brief
 * asks: a volley every 0.71 s of real time, 6.9 m/s toward the wall.
 *
 * The view is 4.9 m: the real 3 m to the wall, nothing compressed, the
 * ball's top and its halo under the frame's top. The poster is the contact.
 */
import { BALL_RADIUS, type Point } from '../../../../src/lib/drills/motion';
import { armTo, groundFoot, jointsOf, racketTo, toeDown } from '../../ik';
import { G, drill, type Pose } from '../../kit';
import { volleyReady } from '../../poses';

const D = 4;
const SLOW = 1.4;
const g = G / (SLOW * SLOW);
const R = BALL_RADIUS.tennis;

const WALL = 3.0;
const NEAR = -0.17; // the back (near, right) foot's ankle
const FAR = 0.22; // the front (far, left) foot's ankle

/** The contact: in front of the body at chest height. */
const C: Point = [0.86, 1.34];

// ── The ball: one volley a second, the same flight each time ──
// Out to the wall at speed v, back at 72 % of it, through C again 1 s later.
const W_X = WALL - R;
const dist = W_X - C[0];
const v = dist * (1 + 1 / 0.72); // loop m/s: dist/v + dist/(0.72 v) = 1 s
const t1 = dist / v;
const vy = g / 2; // up and back down to C's height in 1 s
const yAt = (t: number) => C[1] + vy * t - (g * t * t) / 2;
const W: Point = [W_X, yAt(t1)];

const d = drill({ duration: D, view: [-0.85, 4.05], surface: 'hard', slow: SLOW });
d.prop({ kind: 'wall', x: WALL, side: 'right', height: 3 });

/** On the balls of both feet (heels a little up), or the front foot flat and the back heel up. */
const feet = (p: Pose, back = 82, front = 82) => {
  const q = toeDown(p, 'near', NEAR + 0.17, back);
  return front >= 90 ? groundFoot(q, 'far', FAR) : toeDown(q, 'far', FAR + 0.17, front);
};

/** The free hand on the racket's throat. */
const onThroat = (p: Pose) => armTo(p, 'far', jointsOf(p).racket!.throat);

let ready: Pose = { ...volleyReady(0, { near: NEAR, far: FAR }), x: 0, y: 0.8, torso: 14, head: 6 };
ready = feet(ready);
ready = onThroat(racketTo(ready, [0.68, 1.56], 150));

let set: Pose = { ...ready, x: 0.0, y: 0.795, torso: 13, head: 7 };
set = feet(set);
set = racketTo(set, [0.6, 1.48], 140);
set = armTo(set, 'far', [0.42, 1.02]);

let contact: Pose = { ...ready, x: 0.035, y: 0.795, torso: 13, head: 9 };
contact = feet(contact, 74, 90);
contact = racketTo(contact, C, 128);
contact = armTo(contact, 'far', [0.42, 0.97]);

let follow: Pose = { ...contact, x: 0.045, y: 0.795, torso: 13, head: 9 };
follow = feet(follow, 74, 90);
follow = racketTo(follow, [0.98, 1.27], 124);
follow = armTo(follow, 'far', [0.42, 0.96]);

// As the ball meets the wall the knees give a little: staying on the toes.
let dip: Pose = { ...ready, y: 0.782, torso: 15 };
dip = onThroat(racketTo(feet(dip), [0.68, 1.54], 150));

const p = d.player({ racket: true });
p.at(0, ready);
for (let k = 0; k < 4; k++) {
  p.move(k + 0.24, set, { keys: 1 })
    .move(k + 0.35, contact, { keys: 1, ease: 'in' })
    .move(k + 0.47, follow, { keys: 1, ease: 'out' })
    .move(k + 0.77, ready, { keys: 2 })
    .move(k + 0.9, dip, { keys: 1 })
    .move(k + 1, ready, { keys: 1 });
}

const b = d.ball('tennis');
const T0 = 0.35;
// Loop time 0 falls on the way back from the wall.
const back = (t: number): Point => {
  // t after the wall: from W towards C
  const x = W_X - 0.72 * v * t;
  return [x, yAt(t1 + t)];
};
const P0 = back(1 - t1 - T0);
b.at(0, P0).fly(T0, C);
for (let k = 0; k < 4; k++) {
  const tc = T0 + k;
  b.fly(tc + t1, W);
  if (k < 3) b.fly(tc + 1, C);
}
b.fly(D, P0);

d.cue(0, 0).cue(0.24, 1).cue(2.24, 2);
d.poster(T0);

export default d.build();
