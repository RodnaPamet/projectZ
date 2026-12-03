/**
 * fb-sole-taps: the soles take turns on top of a still ball, a small hop
 * between taps.
 *
 * The player faces right, just behind the ball, knees bent, on the balls of
 * the feet. The near foot rests lightly on top of the ball, the front of the
 * sole (just under the toes) on it and the foot about level, the knee up;
 * the far foot stands on its toe a hand's width behind the ball. Then a small
 * hop: the near foot lifts off the ball and comes back over its rear to the
 * grass as the far foot pushes off its toe and rises behind the ball, and
 * the far sole comes onto the ball from above. The arms pump as in a run,
 * the arm opposite the tapping leg forward. Ten taps a loop, one every 0.4 s
 * (75 in 30 s, a decent pace for the text's sets); the ball never moves.
 *
 * Each tap: the foot settles onto the ball decelerating (a touch, not a
 * stamp: it bears no weight) and leaves it at once, up and back, so the toe
 * clears the back of the ball on its way down (and the rising foot clears
 * it on its way up: the toes are written as points on a path around the
 * ball, never through it). The standing foot pushes off its toe, both feet
 * are off the grass for about 0.05 s (a hop of about 2 cm), and the other
 * foot lands on its toe where the first one stood.
 *
 * The view is 4.2 m (the brief's 4.5 m, a little tighter so the feet read on
 * the card; the head still clears the top). The poster is a near-foot tap.
 * Deviation from the brief: a tap every 0.4 s, not 0.5 s, so the feet read
 * as quick and light; the cues show step 2 only, since the loop never stops
 * in a plain stance (step 1's posture is held throughout) and does not show
 * the moving variation of step 4.
 */
import { BALL_RADIUS, STROKE, type Point } from '../../../../src/lib/drills/motion';
import { legTo, swapSides, toeDown, type Side } from '../../ik';
import { drill, type Pose } from '../../kit';

const D = 4;
/** One tap every HALF seconds, the feet taking turns. */
const HALF = 0.4;
const R = BALL_RADIUS.football;
const BALL: Point = [0.32, R];
/** Where a foot on the ground puts its toe: a hand's width behind the ball, on the ball of the foot. */
const TOE = 0.08;
/** The pelvis, a little behind the standing foot's toe, and its height at a tap. */
const X = -0.02;
const Y = 0.87;

const d = drill({ duration: D, view: [-1.95, 2.25], surface: 'grass' });

const FOOT = { near: 'nearFoot', far: 'farFoot' } as const;

/**
 * The arms at `s` (0 to 1) of a half: at 0 the near foot taps, so the near
 * arm is back and the far arm forward; at 1 the reverse. A smooth swing that
 * turns round at the taps, as in a run.
 */
function arms(s: number): Partial<Pose> {
  const back = [-34, 48];
  const front = [40, 112];
  const at = (a: number, b: number) => a + (b - a) * s;
  return {
    nearUpperArm: at(back[0]!, front[0]!),
    nearForearm: at(back[1]!, front[1]!),
    farUpperArm: at(front[0]!, back[0]!),
    farForearm: at(front[1]!, back[1]!),
  };
}

/** The body `t` seconds into a half (the near foot tapping at 0), `lift` metres up. */
function body(t: number, lift: number): Pose {
  return {
    x: X,
    y: Y + lift,
    facing: 1,
    torso: 10,
    head: 30,
    nearThigh: 0,
    nearShin: 0,
    nearFoot: 90,
    farThigh: 0,
    farShin: 0,
    farFoot: 90,
    nearUpperArm: 0,
    nearForearm: 0,
    farUpperArm: 0,
    farForearm: 0,
    ...arms((1 - Math.cos((Math.PI * t) / HALF)) / 2),
  };
}

/**
 * The leg so the front of its sole (0.11 along the foot, just under the
 * toes) rests on top of the ball; `lift` and `back` move the foot off it.
 */
function soleOn(pose: Pose, side: Side, foot: number, lift = 0, back = 0): Pose {
  const rad = (foot * Math.PI) / 180;
  const dir: Point = [pose.facing * Math.sin(rad), -Math.cos(rad)];
  const top: Point = [pose.facing * Math.cos(rad), Math.sin(rad)];
  const out = STROKE.foot / 2 + R;
  const ankle: Point = [
    BALL[0] - 0.11 * dir[0] + out * top[0] - back,
    BALL[1] - 0.11 * dir[1] + out * top[1] + lift,
  ];
  return legTo({ ...pose, [FOOT[side]]: foot }, side, ankle);
}

/** The leg so the toe (the foot's front end) is on a world point in the air, the foot at `foot`. */
function toeAt(pose: Pose, side: Side, toe: Point, foot: number): Pose {
  const rad = (foot * Math.PI) / 180;
  const ankle: Point = [toe[0] - pose.facing * 0.17 * Math.sin(rad), toe[1] + 0.17 * Math.cos(rad)];
  return legTo({ ...pose, [FOOT[side]]: foot }, side, ankle);
}

// One half, written for the near foot leaving the ball and the far foot
// taking the next tap (the other half is the same body with its sides
// swapped). The toes go round the back of the ball, never through it.
type Key = [t: number, pose: Pose];
const half: Key[] = [];
const key = (t: number, lift: number, near: (p: Pose) => Pose, far: (p: Pose) => Pose) =>
  half.push([t, far(near(body(t, lift)))]);
// The tap: the near sole rests on the ball, the knee up; the far foot on its toe behind it.
key(0, 0, (p) => soleOn(p, 'near', 86), (p) => toeDown(p, 'far', TOE, 74));
// Off the ball at once, up and a little back; the far foot pushes on its toe.
key(0.05, 0.008, (p) => soleOn(p, 'near', 84, 0.04, 0.03), (p) => toeDown(p, 'far', TOE, 66));
// The near toe comes back over the rear of the ball; the far heel high.
key(0.1, 0.016, (p) => toeAt(p, 'near', [0.21, 0.28], 78), (p) => toeDown(p, 'far', TOE, 58));
// The hop: both feet off the grass, the near toe dropping behind the ball.
key(
  0.155,
  0.024,
  (p) => toeAt(p, 'near', [0.14, 0.13], 70),
  (p) => toeAt(p, 'far', [TOE + 0.005, 0.065], 56),
);
// The near foot lands on its toe where the far one stood; the far knee lifts.
key(0.21, 0.012, (p) => toeDown(p, 'near', TOE, 64), (p) => toeAt(p, 'far', [0.12, 0.15], 68));
// The far toe rises behind the ball, above its top.
key(0.28, 0.004, (p) => toeDown(p, 'near', TOE, 70), (p) => toeAt(p, 'far', [0.22, 0.3], 80));
// Over the ball, about to settle onto it.
key(0.34, 0, (p) => toeDown(p, 'near', TOE, 73), (p) => soleOn(p, 'far', 86, 0.03, 0.015));

const p = d.player();
const taps = Math.round(D / HALF);
for (let k = 0; k < taps; k++) {
  const side = (pose: Pose) => (k % 2 === 0 ? pose : swapSides(pose));
  half.forEach(([t, pose], i) => {
    // Leave the ball from rest, settle onto it decelerating; linear between.
    const ease = i === 0 ? 'in' : i === half.length - 1 ? 'out' : undefined;
    p.at(k * HALF + t, side(pose), ease);
  });
}
p.loop();

const b = d.ball('football');
b.at(0, BALL).hold(D);

d.cue(0, 1);
d.poster(0);

export default d.build();
