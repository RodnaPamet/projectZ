/**
 * fb-throw-in: a two-handed throw-in to a partner, who stops it and tosses it back.
 *
 * The player stands on the left facing right, just behind the line (a cone
 * marks it), the front (near) foot a little ahead, holding the ball at chest
 * height. Both hands take the ball up past the face, over the top of the
 * head and behind it in one smooth arc (keys along a curve, the hands on the
 * ball at each, leaving and arriving at rest): elbows up and forward, back
 * arched a little, knees bent, the back heel up with its toe on the grass.
 * Then the legs and the trunk drive, the arms whip forward over the top and
 * the ball leaves both hands just in front of and above the head, both feet
 * still on the ground (the back toe drags); the arms follow through toward
 * the partner's feet. The ball flies a low arc and lands at the partner's
 * feet; the partner (lavender, facing left) has the foot up, toes up, and
 * brings the front of the sole down onto it as it lands, stopping it dead;
 * then lifts the foot up and back off it, puts it down behind it, bends (a
 * hip hinge, the ball out in front of the toes so the knees stay behind it),
 * lifts it up in front of the knees to the waist and tosses it back underarm
 * with both hands; the player catches it at chest height and gives with it,
 * back to the start.
 *
 * The ball: it passes over the head, clear of it, and leaves the hands at
 * 1.97 m at 5.9 m/s, 10° up (the direction the hands carry it over the top),
 * tops out at 2.0 m and lands 4.3 m on in 0.74 s, where the sole stops it as
 * it lands. The toss back leaves at waist height at 6.6 m/s, tops out at
 * 1.9 m and reaches the player's hands in 0.8 s. The ball sits in the hands
 * at every key of both throws.
 *
 * Distances: the text's 6 m is drawn as 5 m between the two (pelvis to
 * pelvis), so the view is 7.4 m and the figures stay large on the card.
 * Deviations from the brief: the partner is 5 m away, not 6 m; the loop is
 * 5 s, not 6 s (the brief's last second is a hold); the catch comes at
 * 4.1 s. The poster is the release.
 */
import { BALL_RADIUS, STROKE, type Point } from '../../../../src/lib/drills/motion';
import { armTo, groundFoot, legTo, toeDown, type Side } from '../../ik';
import { drill, type Pose } from '../../kit';

const D = 5;
const R = BALL_RADIUS.football;
/** The partner's pelvis: 5 m away (the text's 6 m, drawn closer so the figures stay large). */
const PX = 5.0;

const d = drill({ duration: D, view: [-1.2, 6.2], surface: 'grass' });
const g = d.gravity;

function body(x: number, y: number, facing: 1 | -1, angles: Partial<Pose>): Pose {
  return {
    x,
    y,
    facing,
    torso: 4,
    head: 6,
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

/**
 * The pelvis height that puts the shoulder `arm` metres from a hand target,
 * for a body at pelvis x facing `facing`, leaning `torso` degrees: how low a
 * bend must go to pick a ball up.
 */
function bendTo(x: number, facing: 1 | -1, torso: number, hand: Point, arm = 0.55): number {
  const sx = x + facing * 0.48 * Math.sin((torso * Math.PI) / 180);
  const dx = hand[0] - sx;
  return hand[1] + Math.sqrt(arm * arm - dx * dx) - 0.48 * Math.cos((torso * Math.PI) / 180);
}

/** Both hands on the ball, `back` metres behind its middle (the way the ball goes), `down` below. */
function hands(p: Pose, ball: Point, back = 0.03, down = 0.02): Pose {
  const x = ball[0] - p.facing * back;
  p = armTo(p, 'near', [x - p.facing * 0.01, ball[1] - down]);
  return armTo(p, 'far', [x + p.facing * 0.01, ball[1] - down + 0.01]);
}

// ── The player: front (near) foot a little ahead, just behind the line ──
const P_NEAR = 0.16;
const P_FAR = -0.14;
const pFeet = (p: Pose) => groundFoot(groundFoot(p, 'near', P_NEAR), 'far', P_FAR);
/** The back foot up on its toe, the toe where it stood. */
const backToe = (p: Pose, foot: number) => toeDown(p, 'far', P_FAR + 0.17, foot);

const CHEST: Point = [0.34, 1.24];
const start = hands(pFeet(body(0, 0.88, 1, { torso: 4, head: 4 })), CHEST, 0.02, 0.04);

// Up in front of the face, over the top of the head, then behind it: elbows
// up and forward, back arched, knees bent, back heel up. One smooth arc,
// written as keys a few hundredths of a second apart along it, the hands on
// the ball at every one: the ball starts from rest at the chest, is quickest
// over the head and comes to rest behind it.
const T_BACK = 0.56;
const WIND: Point[] = [CHEST, [0.25, 1.62], [0.06, 1.9], [-0.18, 1.88], [-0.36, 1.7]];
/** The body along the wind-up, at the arc's via points (fractions of its length below). */
const WIND_BODY = [
  { x: 0, y: 0.88, torso: 4, head: 4, heel: 90, back: 0.02, down: 0.04 },
  { x: -0.01, y: 0.877, torso: 0, head: -4, heel: 90, back: 0.03, down: 0.02 },
  { x: -0.02, y: 0.87, torso: -5, head: -8, heel: 88, back: 0.02, down: 0.03 },
  { x: -0.035, y: 0.853, torso: -10, head: -6, heel: 74, back: -0.01, down: 0.02 },
  { x: -0.05, y: 0.835, torso: -12, head: -2, heel: 62, back: -0.03, down: 0.0 },
];
/** A Catmull-Rom curve through the via points, sampled by arc length. */
const windCurve = (() => {
  const pts: Point[] = [];
  const P = [WIND[0]!, ...WIND, WIND[WIND.length - 1]!];
  for (let i = 1; i < P.length - 2; i++) {
    const [p0, p1, p2, p3] = [P[i - 1]!, P[i]!, P[i + 1]!, P[i + 2]!];
    for (let k = 0; k < 40; k++) {
      const u = k / 40;
      const c = (a: number, b: number, c2: number, d2: number) =>
        0.5 *
        (2 * b +
          (-a + c2) * u +
          (2 * a - 5 * b + 4 * c2 - d2) * u * u +
          (-a + 3 * b - 3 * c2 + d2) * u * u * u);
      pts.push([c(p0[0], p1[0], p2[0], p3[0]), c(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  pts.push(WIND[WIND.length - 1]!);
  const len = [0];
  for (let i = 1; i < pts.length; i++)
    len.push(len[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  const total = len[len.length - 1]!;
  // Each via point's fraction of the length, for the body's own blend.
  const via = WIND.map((_, i) => len[Math.min(i * 40, pts.length - 1)]! / total);
  const at = (f: number): Point => {
    const target = f * total;
    let i = 1;
    while (i < len.length - 1 && len[i]! < target) i++;
    const s0 = (target - len[i - 1]!) / Math.max(1e-9, len[i]! - len[i - 1]!);
    return [
      pts[i - 1]![0] + (pts[i]![0] - pts[i - 1]![0]) * s0,
      pts[i - 1]![1] + (pts[i]![1] - pts[i - 1]![1]) * s0,
    ];
  };
  return { at, via };
})();
/** The player `f` of the way along the wind-up (0 at the chest, 1 behind the head), hands on the ball. */
function windUp(f: number): { pose: Pose; ball: Point } {
  const v = windCurve.via;
  let i = 0;
  while (i < v.length - 2 && v[i + 1]! < f) i++;
  const s0 = Math.min(1, Math.max(0, (f - v[i]!) / (v[i + 1]! - v[i]!)));
  const [a, c] = [WIND_BODY[i]!, WIND_BODY[i + 1]!];
  const mixed = (k: keyof (typeof WIND_BODY)[number]) => a[k] + (c[k] - a[k]) * s0;
  const ball = windCurve.at(f);
  let pose = body(mixed('x'), mixed('y'), 1, { torso: mixed('torso'), head: mixed('head') });
  pose = groundFoot(pose, 'near', P_NEAR);
  const heel = mixed('heel');
  pose = heel > 89.5 ? groundFoot(pose, 'far', P_FAR) : backToe(pose, heel);
  return { pose: hands(pose, ball, mixed('back'), mixed('down')), ball };
}
const BACK = windUp(1).ball;
const back = windUp(1).pose;
/** The wind-up's keys: smoothstep in time, so it leaves and arrives at rest. */
const WIND_KEYS = 9;

// The throw: legs and trunk drive, the arms whip the ball forward over the
// top of the head (clear of it) and let go just in front of it, rising a
// little. The flight is solved from that direction for the partner's feet.
const T_REL = 0.84;
const LAND: Point = [PX - 0.42, R];
const OVER: Point = [-0.08, 1.9];
const REL: Point = [0.3, 1.97];
const AIM = Math.atan2(REL[1] - OVER[1], REL[0] - OVER[0]);
const FLIGHT = Math.sqrt((2 * ((LAND[0] - REL[0]) * Math.tan(AIM) - (LAND[1] - REL[1]))) / g);
const SPEED = (LAND[0] - REL[0]) / (FLIGHT * Math.cos(AIM));
const T_LAND = T_REL + FLIGHT;
/** Over the head at the release speed; from rest behind the head to it, accelerating. */
const T_OVER = T_REL - Math.hypot(REL[0] - OVER[0], REL[1] - OVER[1]) / SPEED;
const T_GO = T_OVER - (2 * Math.hypot(OVER[0] - BACK[0], OVER[1] - BACK[1])) / SPEED;
const over = hands(
  backToe(
    groundFoot(
      body(-0.02, 0.86, 1, {
        torso: -2,
        head: -12,
        nearUpperArm: 175,
        nearForearm: 220,
        farUpperArm: 175,
        farForearm: 220,
      }),
      'near',
      P_NEAR,
    ),
    56,
  ),
  OVER,
  0.03,
  0.07,
);
const release = hands(
  backToe(
    groundFoot(
      body(0.03, 0.875, 1, {
        torso: 12,
        head: 2,
        nearUpperArm: 155,
        nearForearm: 160,
        farUpperArm: 155,
        farForearm: 160,
      }),
      'near',
      P_NEAR,
    ),
    48,
  ),
  REL,
  0.03,
  0.08,
);
// Follow-through to the partner's feet, the back toe dragging on the grass.
let follow = backToe(groundFoot(body(0.06, 0.86, 1, { torso: 24, head: 14 }), 'near', P_NEAR), 42);
follow = armTo(armTo(follow, 'near', [0.72, 1.14]), 'far', [0.74, 1.16]);
// Up again, watching the partner.
const watch = pFeet(
  body(0, 0.885, 1, {
    torso: 4,
    head: 2,
    nearUpperArm: -6,
    nearForearm: 20,
    farUpperArm: 8,
    farForearm: 30,
  }),
);
// Ready to catch: hands up in front.
const T_CATCH = 4.12;
const CATCH: Point = [0.47, 1.28];
let reachOut = pFeet(body(0.01, 0.87, 1, { torso: 6, head: 4 }));
reachOut = armTo(armTo(reachOut, 'near', [0.5, 1.3]), 'far', [0.52, 1.32]);
const caught = hands(pFeet(body(0.01, 0.87, 1, { torso: 6, head: 4 })), CATCH, -0.03, 0.0);
const GIVE: Point = [0.38, 1.24];
const given = hands(pFeet(body(0, 0.875, 1, { torso: 4, head: 4 })), GIVE, 0.0, 0.03);

const p = d.player();
p.at(0, start);
for (let k = 1; k <= WIND_KEYS; k++) {
  const u = k / WIND_KEYS;
  const f = u * u * (3 - 2 * u);
  p.move(T_BACK * u, windUp(f).pose, { keys: 0, ease: 'linear' });
}
p.hold(T_GO)
  .move(T_OVER, over, { keys: 1, ease: 'in' })
  .move(T_REL, release, { keys: 1, ease: 'linear' })
  .move(T_REL + 0.3, follow, { keys: 2, ease: 'out' })
  .move(1.75, watch, { keys: 3 })
  .hold(3.4)
  .move(T_CATCH - 0.25, reachOut, { keys: 1 })
  .move(T_CATCH, caught, { keys: 1, ease: 'out' })
  .move(T_CATCH + 0.22, given, { keys: 1, ease: 'out' })
  .move(D, start, { keys: 2 });

// ── The partner, facing left, 5 m away ──
// The near foot under the pelvis, the far one a little back: the ball lands
// 0.4 m in front of the near foot, where the sole stops it and the hands can
// reach it with the knees behind it.
const Q_NEAR = PX - 0.02;
const Q_FAR = PX + 0.17;
const qFeet = (p: Pose) => groundFoot(groundFoot(p, 'near', Q_NEAR), 'far', Q_FAR);
const ready = qFeet(
  body(PX + 0.04, 0.86, -1, {
    torso: 10,
    head: 8,
    nearUpperArm: 16,
    nearForearm: 60,
    farUpperArm: 10,
    farForearm: 54,
  }),
);

const FOOT = { near: 'nearFoot', far: 'farFoot' } as const;
/**
 * The leg so the front of its sole (`along` the foot from the ankle) rests on
 * top of a ball at `ball`, the foot at `foot`, `lift` metres above it.
 */
function soleOn(p: Pose, side: Side, foot: number, ball: Point, lift = 0, along = 0.08): Pose {
  const rad = (foot * Math.PI) / 180;
  const dir: Point = [p.facing * Math.sin(rad), -Math.cos(rad)];
  const top: Point = [p.facing * Math.cos(rad), Math.sin(rad)];
  const out = STROKE.foot / 2 + R;
  const ankle: Point = [
    ball[0] - along * dir[0] + out * top[0] + -p.facing * lift * 0.25,
    ball[1] - along * dir[1] + out * top[1] + lift,
  ];
  return legTo({ ...p, [FOOT[side]]: foot }, side, ankle);
}

// Weight onto the far foot; the near foot comes up, toes up, high over where
// the ball will land and a little back, out of its way as it comes down.
const shift = groundFoot(
  toeDown(
    body(PX + 0.06, 0.85, -1, {
      torso: 12,
      head: 20,
      nearUpperArm: 12,
      nearForearm: 56,
      farUpperArm: 24,
      farForearm: 64,
    }),
    'near',
    Q_NEAR - 0.17,
    66,
  ),
  'far',
  Q_FAR,
);
/** The partner leaning over the trapping foot, the far foot flat behind. */
const overBall = (lean: number, head: number) =>
  groundFoot(
    body(PX + 0.07, 0.85 - lean / 400, -1, {
      torso: lean,
      head,
      nearUpperArm: 16,
      nearForearm: 50,
      farUpperArm: 30,
      farForearm: 70,
    }),
    'far',
    Q_FAR,
  );
const raise = soleOn(overBall(8, 30), 'near', 106, LAND, 0.13, 0.15);
// The sole comes down onto the ball as it lands: the front of the sole on top
// of it, and it stops dead.
const trap = soleOn(overBall(10, 34), 'near', 100, LAND, 0, 0.15);
// Up and back off the top of the ball, then down behind it where it stood.
const off = soleOn(overBall(10, 32), 'near', 92, LAND, 0.07, 0.3);
const footBack = qFeet(
  body(PX + 0.06, 0.86, -1, {
    torso: 14,
    head: 30,
    nearUpperArm: 10,
    nearForearm: 40,
    farUpperArm: 10,
    farForearm: 40,
  }),
);
/**
 * Bent over the ball, the hands on its upper sides: a hip hinge with the hips
 * back and the knees bent, the pelvis as low as the arms need (`bendTo`), the
 * far heel up. The ball is out in front of the near toe, so the knee never
 * comes over it.
 */
function pickUp(x: number, torso: number, head: number, ball: Point, grip: number): Pose {
  const hand: Point = [ball[0], ball[1] + grip];
  let pose = body(x, bendTo(x, -1, torso, hand, 0.56), -1, { torso, head });
  pose = groundFoot(pose, 'near', Q_NEAR);
  pose = toeDown(pose, 'far', Q_FAR - 0.17, 48);
  pose = armTo(pose, 'near', [hand[0] + 0.01, hand[1]]);
  return armTo(pose, 'far', [hand[0] - 0.01, hand[1] + 0.01]);
}
const bend = pickUp(Q_NEAR + 0.15, 82, 62, LAND, 0.06);
// Up with it in front of the knees, then to the waist, a small swing back,
// and an underarm toss.
const LIFT: Point = [LAND[0] - 0.02, 0.5];
const lifting = pickUp(Q_NEAR + 0.14, 50, 36, LIFT, 0.0);
const WAIST: Point = [PX - 0.3, 0.86];
const lifted = hands(qFeet(body(PX + 0.04, 0.83, -1, { torso: 22, head: 14 })), WAIST, 0.0, 0.06);
const SWING: Point = [PX - 0.26, 0.8];
const swing = hands(qFeet(body(PX + 0.05, 0.81, -1, { torso: 18, head: 10 })), SWING, 0.02, 0.06);
const T_TOSS = 3.32;
const TOSS: Point = [PX - 0.5, 1.02];
const toss = hands(qFeet(body(PX + 0.01, 0.85, -1, { torso: 8, head: 4 })), TOSS, 0.06, 0.07);
let tossed = qFeet(body(PX + 0.01, 0.86, -1, { torso: 6, head: 2 }));
tossed = armTo(armTo(tossed, 'near', [PX - 0.52, 1.36]), 'far', [PX - 0.5, 1.38]);

/** The bend, the ball in the hands, half-way up, at the waist. */
const T_PICK = 2.5;
const T_GRIP = T_PICK + 0.06;
const T_HALF = T_GRIP + 0.25;
const T_WAIST = T_HALF + 0.25;
const q = d.partner();
q.at(0, ready)
  .hold(T_REL)
  .move(T_LAND - 0.45, shift, { keys: 2 })
  .move(T_LAND - 0.16, raise, { keys: 2, lift: 0.05 })
  .move(T_LAND, trap, { keys: 1, ease: 'in' })
  .hold(T_LAND + 0.25)
  .move(T_LAND + 0.4, off, { keys: 1 })
  .move(T_LAND + 0.6, footBack, { keys: 2, lift: 0.04 })
  .move(T_PICK, bend, { keys: 8 })
  .hold(T_GRIP)
  .move(T_HALF, lifting, { keys: 6 })
  .move(T_WAIST, lifted, { keys: 5 })
  .move(3.2, swing, { keys: 1, ease: 'out' })
  .move(T_TOSS, toss, { keys: 1, ease: 'in' })
  .move(T_TOSS + 0.22, tossed, { keys: 1, ease: 'out' })
  .move(4.1, ready, { keys: 2 })
  .loop();

// ── The ball ──
const b = d.ball('football');
b.at(0, CHEST);
for (let k = 1; k <= WIND_KEYS; k++) {
  const u = k / WIND_KEYS;
  b.at(T_BACK * u, windUp(u * u * (3 - 2 * u)).ball);
}
b.hold(T_GO)
  .at(T_OVER, OVER, 'in')
  .at(T_REL, REL)
  .fly(T_LAND, LAND)
  .hold(T_GRIP)
  .at(T_HALF, LIFT, 'inOut')
  .at(T_WAIST, WAIST, 'inOut')
  .at(3.2, SWING, 'out')
  .at(T_TOSS, TOSS, 'in')
  .fly(T_CATCH, CATCH)
  .at(T_CATCH + 0.22, GIVE, 'out')
  .at(D, CHEST, 'inOut');

d.prop({ kind: 'cone', x: P_NEAR + 0.17 + 0.3 });

// Step 1 the stance behind the line (from the catch, across the loop's seam),
// step 2 the ball taken back behind the head, step 3 the throw and the
// follow-through, step 4 the partner's stop and toss back.
d.cue(0, 0)
  .cue(0.12, 1)
  .cue(T_GO, 2)
  .cue(T_LAND - 0.2, 3)
  .cue(T_CATCH + 0.22, 0);
// The still: the ball leaving both hands over the head, both feet down.
d.poster(T_REL);

export default d.build();
