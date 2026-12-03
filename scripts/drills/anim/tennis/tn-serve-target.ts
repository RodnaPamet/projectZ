/**
 * tn-serve-target: the full serve from behind the baseline, over the net.
 *
 * The player faces right, side-on behind the baseline (the white mark under
 * the front toe), ball and racket together in front. Both arms drop
 * together and rise: the ball arm straight up, letting the ball go at eye
 * level, the racket down, back and up behind. Trophy as the toss peaks:
 * knees bent, the ball arm pointing up at the ball, the racket elbow at
 * shoulder height, the racket up behind the head. The legs drive first,
 * the racket arm still loaded; then the elbow rises and the racket loops
 * back and down the back (drawn behind the body) and whips up to meet the
 * ball at full stretch above and in front of the head, the player off the
 * ground. The racket goes on toward the target and down across the body to
 * the far hip (drawn behind again), the player lands on the ball of the
 * front foot inside the baseline, the back leg kicking back. The ball clears
 * the net 0.5 m above the tape and leaves the frame dropping toward the box.
 * The player recovers, steps back behind the baseline (front foot, then
 * back foot), takes a new ball from the pocket and sets for the next serve.
 *
 * Distances: the net is drawn 5.2 m from the baseline, not 11.9; the
 * brief's 14.5 m frame would make the figure tiny on the card. The ball's
 * flight is a true parabola for the distance drawn: 30 m/s real (a club
 * serve), about 10 degrees down off the strings, 0.5 m over the tape. It
 * leaves the strings faster than the racket head follows it after the hit.
 * The box and its cone stay off screen, as the brief says: which half was
 * called cannot be seen from the side, so the loop shows the serve.
 *
 * Slow motion 1.5: the toss, the trophy and the racket drop are the
 * technique, and at real speed the drop to the contact lasts two frames.
 * The toss leaves the fingers at eye level, where the straight arm's hand
 * moves almost straight up, so the ball leaves along the hand's path at its
 * speed; it rises 1.4 m in 0.54 s (real) and falls 0.32 m to the contact.
 *
 * The body is solved, not posed: from the trophy the legs drive at a steady
 * acceleration (the racket arm waits 0.06 s, real, then follows), the feet
 * leave the court 0.07 s (real) before the contact, and from there the
 * pelvis flies a true parabola, still rising at the contact, to the landing
 * 0.27 s (real) later; the landing slows it to rest over the front foot.
 * The racket head is fastest at the ball, about 40 m/s real (the ball leaves
 * at 30: a club serve with spin), and slows steadily after it. The racket's angles are written as it
 * really turns (down, back and up behind to the trophy; back and down the
 * back to the drop; up behind to the contact; forward and down across the
 * body), one turn backwards a loop. The loop is 5.6 s, not 7: the walk back
 * and the new ball take what they take.
 *
 * Steps: 1 standing behind the baseline with the balls (the set, and the new
 * ball from the pocket), 2 the serve, 3 back for the next one (the count).
 * Step 4, serving from the service line, is not shown.
 *
 * The view is 8.2 m. The poster is the contact.
 */
import { BALL_RADIUS, type Point } from '../../../../src/lib/drills/motion';
import { ankle, groundFoot, jointsOf, legTo, racketTo, sweetSpot, toeDown } from '../../ik';
import { G, drill, mix, type Pose } from '../../kit';
import { serveContact, serveStance, serveTrophy } from '../../poses';

const D = 5.6;
const SLOW = 1.5;
const g = G / (SLOW * SLOW);
const R = BALL_RADIUS.tennis;

const BASELINE = 0;
const NET = 5.2;
const FRONT = -0.22; // the front (far) foot's ankle, its toe just behind the baseline
const FRONT_TOE = FRONT + 0.17;
const BACK = -0.7; // the back (near) foot's ankle
const BACK_TOE = BACK + 0.17;

const d = drill({ duration: D, view: [-1.8, 6.4], surface: 'hard', slow: SLOW });
d.prop({ kind: 'line', x: BASELINE - 0.05, x2: BASELINE + 0.05 });
d.prop({ kind: 'net', x: NET });

/** The ball in the tossing (far) hand, on the palm side of the fingers. */
const HOLD = 0.085;
function inHand(pose: Pose): Point {
  const j = jointsOf(pose);
  const f = (pose.farForearm * Math.PI) / 180;
  return [j.farHand[0] + pose.facing * HOLD * Math.cos(f), j.farHand[1] + HOLD * Math.sin(f)];
}

const flatFeet = (p: Pose, near = BACK, far = FRONT) =>
  groundFoot(groundFoot(p, 'near', near), 'far', far);

/** The tossing arm straight (a 4° natural bend) at `theta`. */
const tossArm = (p: Pose, theta: number): Pose => ({
  ...p,
  farUpperArm: theta,
  farForearm: theta + 4,
});

/**
 * The straight arm's angle that brings the ball in its fingers to about eye
 * level (nose height): there the hand moves almost straight up, so the ball
 * leaves along the hand's path.
 */
function eyeLevelAngle(p: Pose): number {
  const eye = jointsOf(p).head[1] - 0.07;
  let lo = 60;
  let hi = 150;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (inHand(tossArm(p, mid))[1] < eye) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

// ── The serve, the racket's angle written as it really turns ──
// Ball and racket together in front.
const stance = serveStance(-0.46, { far: FRONT, near: BACK });

// Both arms drop together: the racket swings down past the front leg and
// back, the ball hand down to the front thigh; the weight rocks back.
let down: Pose = { ...stance, x: -0.53, y: 0.85, torso: 2, head: 4 };
down = flatFeet(down);
down = { ...down, nearUpperArm: 4, nearForearm: 10, racket: -24, farUpperArm: 10, farForearm: 14 };

// Up together: the ball hand lifts straight and lets go at eye level; the
// racket arm swings back and up behind.
let release: Pose = { ...down, x: -0.42, y: 0.835, torso: 1, head: -18 };
release = flatFeet(release);
release = { ...release, nearUpperArm: -62, nearForearm: -40, racket: -96 };
release = tossArm(release, eyeLevelAngle(release));

// Trophy: knees bent, the ball arm up at the ball, the racket elbow at
// shoulder height, the racket up behind the head. The racket arm's angles
// are written as the arm really turns from the backswing (the forearm and
// the racket rotate back and up, never forward over the face).
const P0: Point = [-0.38, 0.81]; // the trophy's pelvis
const trophy0 = serveTrophy(P0[0], { far: FRONT, near: BACK_TOE });
const trophy: Pose = {
  ...trophy0,
  y: P0[1],
  racket: trophy0.racket! - 360,
  nearForearm: trophy0.nearForearm - 360,
};

// Contact: off the ground, stretched up, the arm and racket a little in
// front of the head; the body leans into the court.
const contact0 = serveContact(-0.14);
const contact: Pose = {
  ...contact0,
  torso: 15,
  nearUpperArm: -190,
  nearForearm: -188,
  racket: -194,
};
const C = sweetSpot(contact);

// ── The timing, from the toss: released at T_R, met at T_C ──
const T_DOWN = 1.0;
const T_R = 1.4;
const P_R = inHand(release);
const APEX = C[1] + 0.32;
const up = Math.sqrt((2 * (APEX - P_R[1])) / g);
const fall = Math.sqrt((2 * (APEX - C[1])) / g);
const T_C = T_R + up + fall;
const T_TROPHY = T_R + up - 0.05;

// ── The body from the trophy to the landing, solved ──
// The pelvis's velocity at the contact (loop m/s): into the court, still rising.
const VC: Point = [0.9, 0.55];
const T_OFF = T_C - 0.1; // the feet leave the court
const T_LAND = T_C + 0.4; // the front foot lands
/** In the air: a true parabola through the contact pose's pelvis. */
const flying = (t: number): Point => {
  const s = t - T_C;
  return [contact.x + VC[0] * s, contact.y + VC[1] * s - (g * s * s) / 2];
};
// The drive: a steady acceleration from rest at the trophy into the take-off.
const P_OFF = flying(T_OFF);
const driveSpan = T_OFF - T_TROPHY;
const pelvisAt = (t: number): Point => {
  if (t >= T_OFF) return flying(t);
  const s = Math.max(0, (t - T_TROPHY) / driveSpan) ** 2;
  return [P0[0] + (P_OFF[0] - P0[0]) * s, P0[1] + (P_OFF[1] - P0[1]) * s];
};

/** A pose with its pelvis on the solved path at t. */
const at = (t: number, p: Pose): Pose => ({ ...p, x: pelvisAt(t)[0], y: pelvisAt(t)[1] });

/** The racket arm and the ball arm. */
const arms = (
  p: Pose,
  upper: number,
  fore: number,
  racket: number,
  farUpper: number,
  farFore: number,
): Pose => ({
  ...p,
  nearUpperArm: upper,
  nearForearm: fore,
  racket,
  farUpperArm: farUpper,
  farForearm: farFore,
});

// The legs drive, the arm still loaded: the front heel starts to rise.
const T_A1 = T_C - 0.34;
let a1 = at(T_A1, { ...trophy, torso: -10, head: -25 });
a1 = toeDown(toeDown(a1, 'far', FRONT_TOE, 84), 'near', BACK_TOE, 56);

// The elbow starts up and the forearm back: the racket begins to fall
// behind the head (from here it is drawn behind the body).
const T_A2 = T_C - 0.26;
let a2 = at(T_A2, arms(trophy, -124, -158, -146, 165, 168));
a2 = { ...a2, torso: -9.5, head: -24, racketFront: false };
a2 = toeDown(toeDown(a2, 'far', FRONT_TOE, 74), 'near', BACK_TOE, 46);

// The racket loops back and down, the elbow up; the back foot pushes off.
const T_A3 = T_C - 0.18;
let a3 = at(T_A3, arms(trophy, -162, -108, -64, 150, 150));
a3 = { ...a3, torso: -8, head: -22, racketFront: false };
a3 = toeDown(toeDown(a3, 'far', FRONT_TOE, 62), 'near', BACK_TOE, 36);

// The drop: the racket hangs down the back, the elbow high, the hand
// behind the neck; up on the front toe, the back leg swinging through.
const T_DROP = T_C - 0.11;
let drop = at(T_DROP, arms(trophy, -198, -52, 2, 122, 112));
drop = { ...drop, torso: -6, head: -20, racketFront: false };
drop = toeDown(drop, 'far', FRONT_TOE, 50);
drop = ankle(legTo(drop, 'near', [drop.x - 0.3, 0.26]), 'near', 46);

// Off the ground: the racket comes up behind, trailing the hand.
const T_UP = T_C - 0.055;
let swing = at(T_UP, arms(contact, -196, -98, -78, 82, 100));
swing = { ...swing, torso: 4, head: -14, racketFront: false };
swing = ankle(legTo(swing, 'far', [swing.x + 0.03, 0.17]), 'far', 54);
swing = ankle(legTo(swing, 'near', [swing.x - 0.2, 0.28]), 'near', 46);

// ── After the contact: the arm on toward the target and down across ──
// [t after T_C, racket upper arm, forearm, racket, ball arm upper, forearm, torso, head]
const FOLLOW: Array<[number, number, number, number, number, number, number, number]> = [
  [0.05, -216, -220, -242, 28, 98, 17, 0],
  [0.11, -247, -251, -290, 18, 92, 20, 6],
  [0.18, -277, -282, -335, 8, 80, 23, 10],
  [0.26, -304, -312, -376, -2, 64, 25, 13],
  [0.33, -326, -336, -410, -10, 46, 27, 15],
  [T_LAND - T_C, -340, -352, -428, -16, 30, 28, 16],
];
/** Where the racket crosses to the far side of the body: from this key on it is behind. */
const CROSS = 0.18;
// The back leg kicks back as the front leg reaches for the court.
const LAND_TOE = flying(T_LAND)[0] + 0.3;

const p = d.player({ racket: true });
p.at(0, stance)
  .hold(0.35)
  .move(T_DOWN, down, { keys: 2 })
  .move(T_R, release, { keys: 3, ease: 'in' })
  .move(T_TROPHY, trophy, { keys: 3, ease: 'out' });
// The drive leaves the trophy from rest; the keys after it are on the
// solved path, so every segment from here is linear.
p.move(T_A1, a1, { keys: 0, ease: 'in' })
  .move(T_A2, a2, { keys: 0, ease: 'linear', layerAt: 0 })
  .move(T_A3, a3, { keys: 0, ease: 'linear' })
  .move(T_DROP, drop, { keys: 0, ease: 'linear' })
  .move(T_UP, swing, { keys: 0, ease: 'linear' })
  .move(T_C, contact, { keys: 0, ease: 'linear' });
// The front leg reaches forward from under the hips, its toe pointed, gets
// to its spot early and comes down onto it from above, so it meets the court
// without sliding: [ankle from the pelvis] in the air, then [toe] over the spot.
const FRONT_LEG: Array<{ fromPelvis?: Point; toe?: Point }> = [
  { fromPelvis: [0.03, -0.85] },
  { fromPelvis: [0.08, -0.84] },
  { fromPelvis: [0.13, -0.82] },
  { toe: [LAND_TOE - 0.03, 0.14] },
  { toe: [LAND_TOE, 0.085] },
  {},
];
const FOOT = (58 * Math.PI) / 180;
FOLLOW.forEach(([dt, u, f, r, fu, ff, torso, head], k) => {
  const t = T_C + dt;
  const s = dt / (T_LAND - T_C);
  let key = at(t, arms(contact, u, f, r, fu, ff));
  key = { ...key, torso, head, racketFront: dt < CROSS };
  const leg = FRONT_LEG[k]!;
  if (leg.fromPelvis) {
    key = ankle(
      legTo(key, 'far', [key.x + leg.fromPelvis[0], key.y + leg.fromPelvis[1]]),
      'far',
      54 + 4 * s,
    );
  } else if (leg.toe) {
    key = legTo({ ...key, farFoot: 58 }, 'far', [
      leg.toe[0] - 0.17 * Math.sin(FOOT),
      leg.toe[1] + 0.17 * Math.cos(FOOT),
    ]);
  } else key = toeDown(key, 'far', LAND_TOE, 58);
  // The back knee bends as the leg swings back: a kick, not a straight leg.
  key = { ...key, nearThigh: -8 - 18 * s, nearShin: -12 - 80 * s ** 0.7 };
  key = ankle(key, 'near', 50);
  p.at(t, key);
});

// The landing: onto the ball of the front foot, the knee giving, the body
// carried on over the foot and slowing to rest; the heel comes down.
let absorb: Pose = { ...p.poseAt(T_LAND), x: flying(T_LAND)[0] + 0.1, y: 0.8, torso: 30, head: 16 };
absorb = arms(absorb, -352, -365, -440, -22, 18);
absorb = { ...absorb, racketFront: false, nearThigh: -28, nearShin: -96 };
absorb = ankle(groundFoot(absorb, 'far', LAND_TOE - 0.17), 'near', 50);
p.move(T_LAND + 0.22, absorb, { keys: 5, ease: 'out' });

// Balance: the back foot comes down behind, the body comes up, the racket
// back round to the front of the body.
const LANDED = LAND_TOE - 0.17;
const SETTLE = LANDED - 0.52;
let settle: Pose = {
  ...absorb,
  x: LANDED - 0.26,
  y: 0.83,
  torso: 10,
  head: 6,
  nearUpperArm: -350,
  nearForearm: -300,
  racket: -320,
  farUpperArm: 10,
  farForearm: 40,
  racketFront: true,
};
settle = flatFeet(settle, SETTLE, LANDED);
// The racket comes back round under the hand while it is clear of the
// body: in front of the legs before it changes layer.
let unwind: Pose = { ...mix(absorb, settle, 0.5), racket: -385, racketFront: false };
unwind = { ...unwind, nearThigh: -18, nearShin: -75 };
unwind = ankle(groundFoot(unwind, 'far', LANDED), 'near', 100);
p.move(T_LAND + 0.42, unwind, { keys: 1 }).move(T_C + 1.0, settle, {
  keys: 2,
  lift: 0.05,
  layerAt: 0.3,
});

// Back behind the baseline, two steps: the front foot, then the back foot.
let step1: Pose = {
  ...settle,
  x: (SETTLE + FRONT) / 2 + 0.04,
  y: 0.845,
  torso: 6,
  head: 4,
  racket: -290,
  nearForearm: -290,
};
step1 = flatFeet(step1, SETTLE, FRONT);
let step2: Pose = { ...step1, x: -0.46, y: 0.85, torso: 4, head: 2, racket: -270 };
step2 = flatFeet(step2, BACK, FRONT);
step2 = racketTo(step2, [0.16, 1.18], -250);

// A new ball from the pocket, up to the racket's throat; then the stance
// again, the racket arm one turn on (the serve turned it once, backwards).
const pocket: Pose = { ...step2, farUpperArm: -14, farForearm: 14 };
const stanceAgain: Pose = {
  ...stance,
  racket: stance.racket! - 360,
  nearUpperArm: stance.nearUpperArm - 360,
  nearForearm: stance.nearForearm - 360,
};
const T_POCKET = T_C + 2.2;
p.move(T_C + 1.45, step1, { keys: 3, lift: 0.06 })
  .move(T_C + 1.9, step2, { keys: 3, lift: 0.06 })
  .move(T_POCKET, pocket, { keys: 1 })
  .move(T_C + 2.65, stanceAgain, { keys: 2 })
  .loop();

// ── The ball ──
const b = d.ball('tennis');
b.at(0, inHand(stance)).hold(0.35);
for (let t = 0.35 + 1 / 30; t < T_R - 1e-6; t += 1 / 30) b.at(t, inHand(p.poseAt(t)));
b.at(T_R, P_R).fly(T_C, C);
// The serve: over the net about 0.5 m above the tape, dropping on.
const VX = 20;
const tNet = (NET - C[0]) / VX;
const vy = (1.45 - C[1] + (g * tNet * tNet) / 2) / tNet;
const tOut = (6.9 - C[0]) / VX;
b.fly(T_C + tOut, [6.9, C[1] + vy * tOut - (g * tOut * tOut) / 2]);
b.hide(T_POCKET, inHand(p.poseAt(T_POCKET)));
for (let t = T_POCKET + 1 / 30; t < T_C + 2.65 - 1e-6; t += 1 / 30) b.at(t, inHand(p.poseAt(t)));
b.at(T_C + 2.65, inHand(stance)).hold(D);

d.cue(0, 0)
  .cue(0.35, 1)
  .cue(T_C + 1.0, 2)
  .cue(T_POCKET, 0);
d.poster(T_C);

export default d.build();
