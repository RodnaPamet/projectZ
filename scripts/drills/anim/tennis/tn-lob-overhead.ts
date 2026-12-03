/**
 * tn-lob-overhead: the partner lobs; the player turns side-on, moves back
 * under the ball and hits a controlled overhead back.
 *
 * The player (left, facing right) waits in the ready position 3 m from the
 * net. The partner (right, facing left: a right-hander, the racket in the
 * far hand) drops a ball, lets it bounce and lobs it from the top of the
 * bounce, low to high. As the lob goes up the player turns side-on: the
 * racket goes up behind the head and the free hand points at the ball, and
 * stays on it as it comes down. Small quick steps take the player 1 m back
 * (back foot, front foot, three times). Under the ball the knees bend, the
 * racket drops down the back (drawn behind the body) and swings up to meet
 * the ball above and in front of the head with a straight arm, up on the
 * toes. The racket goes on toward the partner and down across the body to
 * the far hip, its head behind the legs (drawn behind the body). The
 * ball bounces in front of the partner, who catches it on the rise with the
 * free hand, ready to drop it for the next lob; the player steps back in to
 * 3 m from the net.
 *
 * Distances: the player is 3 m from the net and moves 1 m back, as the text
 * says; the partner is drawn 5 m beyond the net, not on the baseline (the
 * text) or 8 m (the brief), so both figures fit an 11.2 m frame; the lob
 * peaks 4.7 m up, not about 6, to stay in the frame. Every flight is a true
 * parabola for the distances drawn, slowed 1.2 to keep the brief's timings:
 * the drop bounces (e = 0.75) to knee height, the lob flies 1.6 s (real),
 * the overhead leaves at 15 m/s (real) 14 degrees down, bounces and is
 * caught at waist height. The ball leaves the strings faster than the
 * racket follows it, so the racket never carries or catches it.
 *
 * Deviations: the partner catches the return and drops the same ball again
 * instead of fetching a new one, so one ball stays in sight all loop. The
 * loop is 5 s, not 7: the walk back and the partner's set take what they
 * take.
 *
 * Steps: 1 the set-up (the feed, the player ready at the net, the walk back
 * to it), 3 the overhead. Steps 2 (catching lobs) and 4 (counting, touching
 * the net) are variants the loop does not show.
 *
 * The racket's angles are written as the arm really turns: up behind the
 * head, back and down the back to the drop, up behind to the contact,
 * forward and down; the upper arm circles once a loop. The poster is the
 * contact.
 */
import { BALL_RADIUS, type Point } from '../../../../src/lib/drills/motion';
import { armTo, groundFoot, jointsOf, racketTo, sweetSpot, toeDown } from '../../ik';
import { G, drill, mix, type Pose } from '../../kit';

const D = 5.0;
const SLOW = 1.2;
const g = G / (SLOW * SLOW);
const R = BALL_RADIUS.tennis;

const NET = 0;
const P0 = -3.0; // the player's pelvis at the net position, 3 m from the net
const P1 = -4.0; // under the lob, 1 m back
const Q = 5.0; // the partner's pelvis

const d = drill({ duration: D, view: [-5.2, 6.0], surface: 'hard', slow: SLOW });
d.prop({ kind: 'net', x: NET });

function body(x: number, y: number, facing: 1 | -1, a: Partial<Pose>): Pose {
  return {
    x,
    y,
    facing,
    torso: 10,
    head: 4,
    nearUpperArm: 0,
    nearForearm: 90,
    farUpperArm: 10,
    farForearm: 60,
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

/** The down-angle in the pose's frame that points a limb from `from` at `to`. */
function aim(pose: Pose, from: Point, to: Point): number {
  return (Math.atan2((to[0] - from[0]) * pose.facing, -(to[1] - from[1])) * 180) / Math.PI;
}

// ══ The ball, solved first ══
// The partner drops it from the hand, lets it bounce and lobs it at the top
// of the bounce.
const T_DROP = 0.05;
const DROP_Y = 0.94;
const X_FEED = Q - 0.56;
const tFall = Math.sqrt((2 * (DROP_Y - R)) / g);
const vBounce = 0.75 * g * tFall;
const T_L = T_DROP + tFall + vBounce / g;
const L: Point = [X_FEED, R + (vBounce * vBounce) / (2 * g)];

// The overhead's contact: in front of the head, the arm straight, up on the
// toes (its angles written as the arm turns up from the racket drop: the
// forearm unfolds from 310 to 176). The lob is aimed at its strings.
const NEAR1 = P1 - 0.17;
const FAR1 = P1 + 0.22;
let contact = body(P1 + 0.1, 0.93, 1, {
  torso: 8,
  head: -14,
  nearUpperArm: -188,
  nearForearm: 176,
  racket: 168,
  farUpperArm: 30,
  farForearm: 96,
});
contact = toeDown(toeDown(contact, 'far', FAR1 + 0.17, 70), 'near', NEAR1 + 0.17, 50);
const O = sweetSpot(contact);
const APEX = 4.7;
const lobUp = Math.sqrt((2 * (APEX - L[1])) / g);
const lobDown = Math.sqrt((2 * (APEX - O[1])) / g);
const T_OH = T_L + lobUp + lobDown;
const lobVx = (O[0] - L[0]) / (lobUp + lobDown);
const lobAt = (t: number): Point => {
  const s = Math.min(Math.max(t - T_L, 0), lobUp + lobDown);
  return [L[0] + lobVx * s, L[1] + g * lobUp * s - (g * s * s) / 2];
};

// The overhead back, 15 m/s (real), bouncing in front of the partner, who
// catches it on the rise.
const B: Point = [2.6, R];
const ohVx = 15 / SLOW;
const tOver = (B[0] - O[0]) / ohVx;
const T_B2 = T_OH + tOver;
const ohVy0 = (B[1] - O[1] + (g * tOver * tOver) / 2) / tOver;
const vUp2 = -0.75 * (ohVy0 - g * tOver);
const X_CATCH = Q - 0.55;
const tCatch = (X_CATCH - B[0]) / (0.8 * ohVx);
const T_CATCH = T_B2 + tCatch;
const CATCH: Point = [X_CATCH, R + vUp2 * tCatch - (g * tCatch * tCatch) / 2];

// ══ The player (facing right, the racket in the near hand) ══
const NEAR0 = P0 - 0.17;
const FAR0 = P0 + 0.22;

const onBalls = (p: Pose, near: number, far: number, heel = 82) =>
  toeDown(toeDown(p, 'near', near + 0.17, heel), 'far', far + 0.17, heel);
const flat = (p: Pose, near: number, far: number) =>
  groundFoot(groundFoot(p, 'near', near), 'far', far);
const onThroat = (p: Pose) => armTo(p, 'far', jointsOf(p).racket!.throat);

/**
 * Ready, racket head up in front, at pelvis x with the feet at near/far.
 * `turn` 1 writes the upper arm one turn back: after the overhead it has
 * circled once (back, up, forward and down).
 */
function ready(x: number, near: number, far: number, turn = 0, y = 0.8): Pose {
  const p = onBalls(body(x, y, 1, { torso: 14, head: 6, nearForearm: 120 }), near, far);
  const q = onThroat(racketTo(p, [x + 0.68, 1.56], 150));
  return { ...q, nearUpperArm: q.nearUpperArm - 360 * turn };
}

/** Side-on, the racket up behind the head, the free hand pointing at the ball at time t. */
function prep(x: number, y: number, near: number, far: number, t: number, heel = 90): Pose {
  let p = body(x, y, 1, { torso: -4, head: -24, nearUpperArm: -96, nearForearm: 176, racket: 196 });
  p = heel >= 90 ? flat(p, near, far) : onBalls(p, near, far, heel);
  const j = jointsOf(p);
  const a = aim(p, j.shoulder, lobAt(t));
  const look = aim(p, j.head, lobAt(t)) - 90; // 0 level, negative up
  return { ...p, farUpperArm: a, farForearm: a + 4, head: Math.max(-48, Math.min(10, look)) };
}

const atNet = ready(P0, NEAR0, FAR0);

// Side-on, small quick steps back: the back foot, then the front foot,
// three times a third of a metre.
const T_TURN = T_L + 0.4;
const back: Array<{ t: number; near: number; far: number }> = [];
for (let k = 0; k < 3; k++) {
  const n = NEAR0 + ((NEAR1 - NEAR0) * (k + 1)) / 3;
  back.push({ t: T_TURN + 0.26 * k, near: n, far: FAR0 + ((FAR1 - FAR0) * k) / 3 });
  back.push({ t: T_TURN + 0.26 * k + 0.13, near: n, far: FAR0 + ((FAR1 - FAR0) * (k + 1)) / 3 });
}
const backPoses = back.map(({ t, near, far }) => prep((near + far) / 2 + 0.02, 0.82, near, far, t));

// Under the ball: knees bent, on the balls of the feet.
const T_SET = T_OH - 0.6;
const set = prep(P1 + 0.02, 0.79, NEAR1, FAR1, T_SET, 80);

// The racket drops down the back as the legs push up (drawn behind).
let drop = body(P1 + 0.06, 0.87, 1, {
  torso: -4,
  head: -22,
  nearUpperArm: -200,
  nearForearm: 310,
  racket: 365,
  farUpperArm: 120,
  farForearm: 110,
});
drop = onBalls(drop, NEAR1, FAR1, 70);
drop = { ...drop, racketFront: false };

// Between the two the racket loops back and down behind the head while the
// elbow rises: the forearm turns back as the upper arm turns up, so the hand
// stays by the head (a side view must pass the elbow through straight once;
// it does so with the arm pointing up and back, not reaching overhead).
let cock: Pose = { ...mix(set, drop, 0.5), nearUpperArm: -162, nearForearm: 252, racket: 296 };
cock = onBalls(cock, NEAR1, FAR1, 75);
cock = { ...cock, racketFront: false };
let lift: Pose = { ...mix(set, cock, 0.4), nearUpperArm: -124, nearForearm: 202, racket: 214 };
lift = onBalls(lift, NEAR1, FAR1, 78);
lift = { ...lift, racketFront: false };

// Down across the body to the far hip, the racket pointing back behind it
// (drawn behind), the weight forward.
let finish = body(P1 + 0.16, 0.8, 1, {
  torso: 26,
  head: 14,
  nearUpperArm: -348,
  nearForearm: 5,
  racket: -80,
  farUpperArm: -20,
  farForearm: 20,
});
finish = toeDown(groundFoot(finish, 'far', FAR1), 'near', NEAR1 + 0.17, 55);

/** The follow-through's feet, by `u` of the way: the front heel coming down, the back one up. */
function settleFeet(p: Pose, u: number): Pose {
  const q = toeDown(p, 'far', FAR1 + 0.17, 70 + 20 * u);
  return toeDown(q, 'near', NEAR1 + 0.17, 50 + 5 * u);
}

// Settled after the stroke, the back foot flat and the front one on its
// ball; then small steps forward to the net: front foot, back foot.
const settledFeet = (p: Pose, near: number, far: number) =>
  toeDown(groundFoot(p, 'near', near), 'far', far + 0.17, 82);
const recovered = settledFeet(ready(P1, NEAR1, FAR1, 1, 0.82), NEAR1, FAR1);
const T_HOME = T_OH + 0.98;
const fwd: Array<{ t: number; near: number; far: number }> = [];
for (let k = 0; k < 3; k++) {
  const f = FAR1 + ((FAR0 - FAR1) * (k + 1)) / 3;
  fwd.push({ t: T_HOME + 0.32 * k + 0.16, near: NEAR1 + ((NEAR0 - NEAR1) * k) / 3, far: f });
  fwd.push({ t: T_HOME + 0.32 * k + 0.32, near: NEAR1 + ((NEAR0 - NEAR1) * (k + 1)) / 3, far: f });
}
const fwdPoses = fwd.map(({ near, far }, k) => {
  const pose = ready((near + far) / 2 + 0.02, near, far, 1, k === 0 ? 0.82 : 0.8);
  // The first front step: the back foot still flat behind.
  return k === 0 ? settledFeet(pose, near, far) : pose;
});

const p = d.player({ racket: true });
p.at(0, atNet).hold(T_L + 0.15);
back.forEach(({ t }, k) =>
  p.move(t, backPoses[k]!, { keys: 3, lift: 0.07, ease: k === 0 ? 'inOut' : 'linear' }),
);
p.move(T_SET, set, { keys: 5 })
  .hold(T_OH - 0.55)
  .move(T_OH - 0.46, lift, { keys: 0, layerAt: 0, ease: 'in' })
  .move(T_OH - 0.33, cock, { keys: 0, ease: 'linear' })
  .move(T_OH - 0.27, drop, { keys: 1, ease: 'linear' })
  .move(T_OH, contact, { keys: 2, ease: 'in' });
// The follow-through, key by key: the arm slows steadily from the ball to
// the finish down across the body (starting slower than the ball, which
// leaves the strings), while the body settles forward.
const ARM = ['nearUpperArm', 'nearForearm', 'farUpperArm', 'farForearm', 'racket'] as const;
const T_FOLLOW = 0.7;
for (let k = 1; k <= 7; k++) {
  const u = k / 7;
  const settle = u * u * (3 - 2 * u);
  const key = mix(contact, finish, settle);
  const a = 1 - (1 - u) * (1 - u);
  for (const n of ARM) key[n] = contact[n]! + (finish[n]! - contact[n]!) * a;
  // From where it hangs straight down in front of the legs, clear of the
  // body, the racket is across on the far side: behind.
  key.racketFront = k < 3;
  p.move(T_OH + T_FOLLOW * u, settleFeet(key, settle), { keys: 0, ease: 'linear' });
}
// Back to ready, the racket coming round to the front once it is out in
// front of the legs again.
p.move(T_HOME, recovered, { keys: 4, layerAt: 0.6 });
fwd.forEach(({ t }, k) => p.move(t, fwdPoses[k]!, { keys: 3, lift: 0.09, ease: 'linear' }));
p.move(D, ready(P0, NEAR0, FAR0, 1), { keys: 1 });

// ══ The partner (a right-hander facing left: the racket in the far hand) ══
// The free (left) hand is the near one. Each pose is built from the one
// before, so the solved angles turn the short way.
const QN = Q - 0.22; // the front (near, left) foot
const QF = Q + 0.17; // the back (far, right) foot
const qFlat = (p: Pose) => flat(p, QN, QF);
/** The ball under the free hand's fingers, about to be let go. */
const UNDER = 0.075;

let qDrop: Pose = { ...body(Q, 0.81, -1, { torso: 14, head: 22, racket: -30 }), racketHand: 'far' };
qDrop = qFlat(qDrop);
qDrop = racketTo(qDrop, [Q + 0.34, 0.46], -30);
qDrop = armTo(qDrop, 'near', [X_FEED, DROP_Y + UNDER]);

// The racket back and low as the ball falls, the knees bending.
let qBack: Pose = { ...qDrop, x: Q + 0.02, y: 0.77, torso: 16, head: 26 };
qBack = toeDown(groundFoot(qBack, 'near', QN), 'far', QF - 0.17, 80);
qBack = racketTo(qBack, [Q + 0.5, 0.55], -50);
qBack = armTo(qBack, 'near', [Q - 0.42, 0.9]);

// Low to high under the ball at the top of its bounce, the face open.
let qHit: Pose = { ...qBack, x: Q - 0.06, y: 0.74, torso: 20, head: 26 };
qHit = toeDown(groundFoot(qHit, 'near', QN), 'far', QF - 0.17, 64);
qHit = racketTo(qHit, L, 62);
qHit = armTo(qHit, 'near', [Q - 0.3, 1.04]);

// On up: the racket rises out toward the lob's line, then finishes high.
let qThrough: Pose = { ...qHit, x: Q - 0.08, y: 0.79, torso: 14, head: 12 };
qThrough = toeDown(groundFoot(qThrough, 'near', QN), 'far', QF - 0.17, 70);
qThrough = racketTo(qThrough, [Q - 0.78, 1.32], 128);
let qFinish: Pose = { ...qThrough, x: Q - 0.08, y: 0.85, torso: 4, head: 6 };
qFinish = toeDown(groundFoot(qFinish, 'near', QN), 'far', QF - 0.17, 64);
qFinish = racketTo(qFinish, [Q + 0.16, 1.86], 220);
qFinish = armTo(qFinish, 'near', [Q - 0.18, 1.16]);

// Ready, the racket in front, both hands, watching.
let qReady: Pose = { ...qFinish, x: Q, y: 0.8, torso: 14, head: 4 };
qReady = qFlat(qReady);
qReady = racketTo(qReady, [Q - 0.68, 1.3], 128);
qReady = armTo(qReady, 'near', jointsOf(qReady).racket!.throat);

// The catch: the free hand meets the ball as it rises off the bounce, then
// gives with it; the racket lowered out of the way.
let qReach: Pose = { ...qReady, torso: 18, head: 14 };
qReach = qFlat(qReach);
qReach = racketTo(qReach, [Q - 0.3, 0.42], 30);
qReach = armTo(qReach, 'near', [CATCH[0] + UNDER + 0.05, CATCH[1] - 0.06]);
const qCatch = armTo(qReach, 'near', [CATCH[0] + UNDER, CATCH[1]]);
const qGive = armTo({ ...qCatch, torso: 16 }, 'near', [CATCH[0] + UNDER + 0.12, CATCH[1] + 0.05]);
let qHold: Pose = { ...qGive, torso: 12, head: 16 };
qHold = qFlat(qHold);
qHold = racketTo(qHold, [Q + 0.1, 0.4], -10);
qHold = armTo(qHold, 'near', [Q - 0.3, 1.0]);

const T_GIVE = T_CATCH + 0.12;
const q = d.partner({ racket: true, racketHand: 'far' });
q.at(0, qDrop)
  .hold(T_DROP)
  .move(T_DROP + 0.32, qBack, { keys: 2 })
  .move(T_L, qHit, { keys: 2, ease: 'in' })
  .move(T_L + 0.14, qThrough, { keys: 1, ease: 'linear' })
  .move(T_L + 0.5, qFinish, { keys: 2, ease: 'out' })
  .move(T_L + 1.1, qReady, { keys: 2 })
  .hold(T_CATCH - 0.4)
  .move(T_CATCH - 0.08, qReach, { keys: 2 })
  .move(T_CATCH, qCatch, { keys: 0, ease: 'linear' })
  .move(T_GIVE, qGive, { keys: 0, ease: 'out' })
  .move(T_GIVE + 0.45, qHold, { keys: 2 })
  .move(D, qDrop, { keys: 2 });

// ══ The ball ══
const b = d.ball('tennis');
b.at(0, [X_FEED, DROP_Y])
  .hold(T_DROP)
  .bounce(T_DROP + tFall, X_FEED)
  .fly(T_L, L)
  .fly(T_OH, O)
  .bounce(T_B2, B[0])
  .fly(T_CATCH, CATCH);
// In the partner's free hand from the catch to the drop: in front of the
// palm as it is caught, under the fingers as it is let go.
const inQHand = (t: number): Point => {
  const hand = jointsOf(q.poseAt(t)).nearHand;
  const s = Math.min(1, Math.max(0, (t - T_GIVE) / (D - 0.15 - T_GIVE)));
  return [hand[0] - UNDER * (1 - s), hand[1] - UNDER * s];
};
for (let t = T_CATCH + 1 / 20; t < D - 1e-6; t += 1 / 20) b.at(t, inQHand(t));
b.at(D, [X_FEED, DROP_Y]);

d.cue(0, 0)
  .cue(T_L + 0.15, 2)
  .cue(T_HOME, 0);
d.poster(T_OH);
export default d.build();
