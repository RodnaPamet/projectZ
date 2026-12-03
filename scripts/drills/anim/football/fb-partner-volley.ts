/**
 * fb-partner-volley: a laces volley back to a partner's hands.
 *
 * The player stands on the left facing right, on the balls of the feet; the
 * partner (lavender) stands 5 m away facing left, holding the ball at waist
 * height. The partner swings it down in front of the thighs and tosses it
 * underarm with both hands, legs and arms together; it loops gently toward
 * the player. The player takes a small step into line with the standing
 * (far) foot, lifts the kicking knee with a short backswing (heel folded
 * back, toes already pointed) and lets the ball drop to just below the knee;
 * the shin swings through and the laces meet it, knee over the ball, toes
 * down, ankle locked. A short follow-through toward the partner, the foot
 * back down, back to the ready spot; the ball flies back low and the partner
 * catches it at the waist, giving with the hands, and holds it for the next.
 *
 * The ball, in real time: the toss leaves the hands at 1.0 m at 5.7 m/s, 36°
 * up, tops out at 1.6 m and drops to the laces at 0.32 m 0.85 s later; the
 * volley sends it back at 7.8 m/s, 31° up, its top at 1.2 m, into the
 * partner's hands at the waist 0.6 s later. The partner's arms bring the
 * ball up to the release at the speed its flight needs, along its line.
 *
 * Timing (sheet.ts fb-partner-volley --speeds): the kicking ankle is fastest
 * just before the ball (3.8 m/s: a gentle swing), after a calm backswing; the
 * foot comes back down at half that speed.
 *
 * The view is 7.6 m: the text's 5 m between them, nothing compressed.
 * Deviations from the brief: the loop is 3.2 s, not 5 s (the brief's last
 * three seconds are waiting); the catch is at 1.95 s, as the brief has it.
 * The poster is the contact.
 */
import type { Point } from '../../../../src/lib/drills/motion';
import { ankle, armTo, ballAt, groundFoot, legTo, toeDown } from '../../ik';
import { drill, type Pose } from '../../kit';

const D = 3.2;
/** The partner's pelvis: the text's 5 m. */
const PX = 5.0;

const d = drill({ duration: D, view: [-1.3, 6.3], surface: 'grass' });
const g = d.gravity;

function body(x: number, y: number, facing: 1 | -1, angles: Partial<Pose>): Pose {
  return {
    x,
    y,
    facing,
    torso: 6,
    head: 8,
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

/** Both hands on the ball, `back` metres behind its middle (toward the body), `down` below. */
function hands(p: Pose, ball: Point, back = 0.03, down = 0.04): Pose {
  const x = ball[0] - p.facing * back;
  p = armTo(p, 'near', [x - p.facing * 0.01, ball[1] - down]);
  return armTo(p, 'far', [x + p.facing * 0.01, ball[1] - down + 0.01]);
}

// ── The partner: holds at the waist, swings, tosses underarm, catches the return ──
const Q_NEAR = PX - 0.1;
const Q_FAR = PX + 0.1;
const qFeet = (p: Pose) => groundFoot(groundFoot(p, 'near', Q_NEAR), 'far', Q_FAR);
const HOLD: Point = [PX - 0.36, 0.96];
const hold = hands(qFeet(body(PX, 0.87, -1, { torso: 8, head: 6 })), HOLD);
// The swing: knees bent, the ball down in front of the thighs; then legs and
// arms together, the ball let go at the waist rising toward the player.
const T_TOSS = 0.5;
const TOSS: Point = [PX - 0.46, 1.0];
const toss = hands(qFeet(body(PX - 0.01, 0.86, -1, { torso: 8, head: 4 })), TOSS, 0.06, 0.07);
let tossed = qFeet(body(PX - 0.01, 0.87, -1, { torso: 6, head: 2 }));
tossed = armTo(armTo(tossed, 'near', [PX - 0.5, 1.32]), 'far', [PX - 0.48, 1.34]);
let waiting = qFeet(body(PX, 0.86, -1, { torso: 10, head: 8 }));
waiting = armTo(armTo(waiting, 'near', [PX - 0.38, 1.0]), 'far', [PX - 0.36, 1.02]);

// ── The player: on the balls of the feet, a small step into line, a laces volley ──
const NEAR = 0.08;
const FAR = -0.06;
let ready = body(0, 0.84, 1, {
  torso: 14,
  head: 10,
  nearUpperArm: 16,
  nearForearm: 70,
  farUpperArm: 12,
  farForearm: 66,
});
ready = toeDown(toeDown(ready, 'near', NEAR + 0.17, 76), 'far', FAR + 0.17, 76);

// The contact: knee over the ball, the thigh high, the shin still slanting
// back, toes pointed down and the ankle locked; the laces on the ball just
// below knee height.
const X_C = 0.12;
const PLANT = X_C - 0.02;
const T_C = 1.35;
let contact = body(X_C, 0.89, 1, {
  torso: 4,
  head: 24,
  nearUpperArm: -36,
  nearForearm: -8,
  farUpperArm: 50,
  farForearm: 84,
  nearThigh: 74,
  nearShin: -18,
  nearFoot: 28,
});
contact = groundFoot(contact, 'far', PLANT);
const C = ballAt(contact, 'near', 'laces');

// The step into line: the far (standing) foot steps up to its spot, heel first.
let step = body(X_C - 0.06, 0.85, 1, {
  torso: 12,
  head: 14,
  nearUpperArm: -10,
  nearForearm: 50,
  farUpperArm: 30,
  farForearm: 74,
});
step = toeDown(step, 'near', NEAR + 0.17, 70);
step = ankle(legTo({ ...step, farFoot: 96 }, 'far', [PLANT - 0.08, 0.12]), 'far', 100);
let planted = body(X_C - 0.03, 0.86, 1, {
  torso: 10,
  head: 18,
  nearUpperArm: -20,
  nearForearm: 30,
  farUpperArm: 40,
  farForearm: 76,
});
planted = groundFoot(planted, 'far', PLANT);
planted = toeDown(planted, 'near', NEAR + 0.17, 58);
// The short backswing: the knee lifts toward the ball, the heel folds back,
// the foot already pointed.
let cocked = body(X_C - 0.01, 0.875, 1, {
  torso: 6,
  head: 22,
  nearUpperArm: -32,
  nearForearm: -4,
  farUpperArm: 48,
  farForearm: 82,
  nearThigh: 48,
  nearShin: -62,
  nearFoot: -8,
});
cocked = groundFoot(cocked, 'far', PLANT);
// A short follow-through toward the partner, the foot still pointed.
let follow = body(X_C + 0.02, 0.89, 1, {
  torso: 3,
  head: 16,
  nearUpperArm: -30,
  nearForearm: 0,
  farUpperArm: 46,
  farForearm: 78,
  nearThigh: 76,
  nearShin: 12,
  nearFoot: 60,
});
follow = groundFoot(follow, 'far', PLANT);
// The foot comes down beside the standing foot; then back to the ready spot.
let down = body(X_C, 0.87, 1, {
  torso: 8,
  head: 10,
  nearUpperArm: -10,
  nearForearm: 40,
  farUpperArm: 30,
  farForearm: 70,
});
down = groundFoot(groundFoot(down, 'far', PLANT), 'near', PLANT + 0.14);

const p = d.player();
p.at(0, ready)
  .hold(0.55)
  .move(0.8, step, { keys: 2, lift: 0.05 })
  .move(0.98, planted, { keys: 2, lift: 0.04 })
  .move(1.2, cocked, { keys: 2, lift: 0.05 })
  .move(T_C, contact, { keys: 1, ease: 'in' })
  .move(T_C + 0.16, follow, { keys: 1, ease: 'out' })
  .move(T_C + 0.66, down, { keys: 3, lift: 0.05 })
  .move(2.6, ready, { keys: 3, lift: 0.05 })
  .loop();

// ── The ball ──
// The toss reaches the player's laces; the arms bring the ball up to the
// release at the speed that flight needs, from rest at the bottom of the swing.
const FLY_IN = T_C - T_TOSS;
const V_TOSS: Point = [
  (C[0] - TOSS[0]) / FLY_IN,
  (C[1] - TOSS[1] + (g * FLY_IN * FLY_IN) / 2) / FLY_IN,
];
const V_SIZE = Math.hypot(V_TOSS[0], V_TOSS[1]);
/** The bottom of the swing: a straight push to the release along the flight's line. */
const SWING: Point = [TOSS[0] - (0.32 * V_TOSS[0]) / V_SIZE, TOSS[1] - (0.32 * V_TOSS[1]) / V_SIZE];
const swing = hands(qFeet(body(PX + 0.03, 0.78, -1, { torso: 24, head: 14 })), SWING, 0.0, 0.07);
const T_SWING = T_TOSS - (2 * 0.32) / V_SIZE;
const T_CATCH = T_C + 0.6;
const CATCH: Point = [PX - 0.4, 1.0];
const caught = hands(qFeet(body(PX, 0.86, -1, { torso: 10, head: 8 })), CATCH, -0.02, 0.0);
const GIVE: Point = [PX - 0.24, 0.96];
const given = hands(qFeet(body(PX + 0.02, 0.865, -1, { torso: 6, head: 6 })), GIVE, 0.0, 0.03);

const q = d.partner();
q.at(0, hold)
  .move(T_SWING, swing, { keys: 1 })
  .move(T_TOSS, toss, { keys: 1, ease: 'in' })
  .move(T_TOSS + 0.25, tossed, { keys: 1, ease: 'out' })
  .move(T_CATCH - 0.25, waiting, { keys: 2 })
  .move(T_CATCH, caught, { keys: 1, ease: 'out' })
  .move(T_CATCH + 0.16, given, { keys: 1, ease: 'out' })
  .move(2.75, hold, { keys: 2 })
  .loop();

const b = d.ball('football');
b.at(0, HOLD)
  .at(T_SWING, SWING, 'inOut')
  .at(T_TOSS, TOSS, 'in')
  .fly(T_C, C)
  .fly(T_CATCH, CATCH)
  .at(T_CATCH + 0.16, GIVE, 'out')
  .at(2.75, HOLD, 'inOut')
  .loop();

d.cue(0, 0)
  .cue(0.8, 3)
  .cue(T_C + 0.25, 2);
d.poster(T_C);

export default d.build();
