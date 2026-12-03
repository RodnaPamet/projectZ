/**
 * tn-racket-bounce: bounce-ups on the strings, the ball never touching the
 * ground (the text's step 2; the brief's loop).
 *
 * The player faces right, knees soft, the racket held out in front at waist
 * height with its face level. Five taps a loop: each one a small push from
 * the elbow (the forearm turns up, the upper arm stays; the racket rises
 * about 10 cm and settles back), never a swing; the ball rises 0.52 m above
 * the strings, to eye level and never over the head (the text's tip), and
 * drops back onto the very same spot; the head follows it up and down.
 *
 * The ball is solved, not drawn: 0.52 m up and back takes 0.65 s under real
 * gravity, so the loop runs at real speed, five taps in 3.25 s (the brief's
 * four taps in 3 s send the ball 0.69 m up, over the top of the head). The
 * push accelerates from rest into the ball (6 cm in 0.1 s) and meets it at
 * 1.2 m/s, the fastest the racket moves: a hand-held racket returns about
 * half the ball's speed, so that much push sends it back as high. Then it
 * slows (4 cm), settles back and waits, level, while the ball is in the air.
 *
 * The figure is keyed from smooth curves of the tap's phase (the racket's
 * height, the gaze at the ball, a 1 cm bob of the knees), so the head can
 * track the ball while the racket waits; the feet stay planted.
 *
 * A side view draws the racket head face-on whatever its tilt, so "face
 * level" is the racket held horizontal, and the ball lands in the middle of
 * the drawn head (the strings seen from a little above). Turning the racket
 * over (the text's step 3) cannot be drawn from the side and is left to the
 * text.
 *
 * The view is 3.9 m (the brief's 4.5, tighter so the figure reads on the
 * card): the top of the frame is 1.75 m up, over the head and the ball's
 * peak. The poster is the ball at the top of its rise, the eyes on it.
 */
import { RIG, type Point } from '../../../../src/lib/drills/motion';
import { groundFoot, jointsOf, racketTo, sweetSpot } from '../../ik';
import { G, drill, type Pose } from '../../kit';
import { tennisReady } from '../../poses';

const D = 3.25;
const TAPS = 5;
/** One tap: the ball's time from the strings back to the strings. */
const TAP = D / TAPS;

/** The racket head's centre while it waits: waist high, in front. */
const XC = 0.88;
const REST = 0.95;
/** The push: from rest it accelerates for T_IN s into the ball, meets it at V_HIT, slows for T_OUT s. */
const V_HIT = 1.2;
const T_IN = 0.1;
const T_OUT = 0.07;
const L_IN = (V_HIT * T_IN) / 2;
const L_OUT = (V_HIT * T_OUT) / 2;
/** Back at rest by then, waiting for the ball. */
const SETTLED = 0.37;

/** The ball's speed off the strings: up and back in TAP seconds. */
const V0 = (G * TAP) / 2;

/** The feet, planted all loop. */
const NEAR = 0.1;
const FAR = -0.12;

const d = drill({ duration: D, view: [-1.45, 2.45], surface: 'hard' });

// ── The curves of one tap, τ in [0, TAP), the contact at τ = 0 ──

/** How far the racket is above its resting height: up into the ball, a little on, back down. */
function lift(tau: number): number {
  if (tau >= TAP - T_IN) {
    const u = tau - (TAP - T_IN);
    return (V_HIT / (2 * T_IN)) * u * u;
  }
  if (tau <= T_OUT) return L_IN + V_HIT * tau - (V_HIT / (2 * T_OUT)) * tau * tau;
  if (tau <= SETTLED) {
    const u = (tau - T_OUT) / (SETTLED - T_OUT);
    return (L_IN + L_OUT) * (1 - u * u * (3 - 2 * u));
  }
  return 0;
}

/** The ball's height τ after a contact. */
const CONTACT_Y = REST + L_IN;
const ballY = (tau: number) => CONTACT_Y + V0 * tau - (G * tau * tau) / 2;

/** The knees: a 1 cm bob, lowest just before the push, rising with it. */
const pelvisY = (tau: number) => 0.85 + 0.006 * Math.cos((2 * Math.PI * (tau - 0.25)) / TAP);

/** The head follows the ball: most of the gaze, a touch late (the eyes lead). */
function headAngle(tau: number, eye: Point, ballX: number): number {
  const t = (((tau - 0.02) % TAP) + TAP) % TAP;
  const down = (Math.atan2(eye[1] - ballY(t), ballX - eye[0]) * 180) / Math.PI;
  return 0.9 * down + 2;
}

/** The body at τ, the racket at rest (the push is added by `pose`). */
function body(tau: number): Pose {
  let p: Pose = { ...tennisReady(0), x: 0, y: pelvisY(tau), torso: 10, head: 20 };
  p = groundFoot(groundFoot(p, 'near', NEAR), 'far', FAR);
  p = racketTo(p, [XC, REST], 90);
  // The free arm hangs relaxed, a little forward, for balance.
  return { ...p, farUpperArm: 12, farForearm: 48 };
}

/** The upper arm stays where it holds the racket at rest: the push comes from the elbow. */
const UPPER = body(0.25).nearUpperArm;
/** Elbow to hand centre. */
const FORE = RIG.forearm + RIG.hand;

/** The forearm turned up about the still elbow so the racket head is `lift` above its rest. */
function pose(tau: number, ballX = XC): Pose {
  let p: Pose = { ...body(tau), nearUpperArm: UPPER };
  const elbow = jointsOf(p).nearElbow;
  const handY = REST + lift(tau);
  // hand = elbow + FORE·(sin F, −cos F): the forward solution.
  const forearm = (Math.acos((elbow[1] - handY) / FORE) * 180) / Math.PI;
  p = { ...p, nearForearm: forearm, racket: 90 };
  const eye: Point = [0.2, 1.52];
  return { ...p, head: headAngle(tau, eye, ballX) };
}

// The ball meets the strings at the head's centre at the contact.
const contact = sweetSpot(pose(0));

// Keys a tap: the push in and out (eased: a constant push into the ball and
// a constant slowing after it), the settle, and the gaze while it waits.
const PHASES: Array<[number, 'in' | 'out' | undefined]> = [
  [0, 'out'],
  [T_OUT, undefined],
  [0.14, undefined],
  [0.21, undefined],
  [0.27, undefined],
  [TAP / 2, undefined],
  [SETTLED, undefined],
  [0.46, undefined],
  [TAP - T_IN, 'in'],
];

const p = d.player({ racket: true });
for (let k = 0; k < TAPS; k++)
  for (const [tau, ease] of PHASES) p.at(k * TAP + tau, pose(tau, contact[0]), ease);
p.loop();

// ── The ball: straight up and back onto the strings, five times ──
const b = d.ball('tennis');
b.at(0, contact);
for (let k = 1; k <= TAPS; k++) b.fly(k * TAP, contact);

// The whole loop is the text's step 2: tap, tap, tap, no bounce.
d.cue(0, 1);
// The still: the ball at the top of its rise, at eye level, the eyes on it,
// the racket waiting level.
d.poster(TAP / 2);

export default d.build();
