import {
  BALL_RADIUS,
  COLORS,
  RACKET,
  STANDING_PELVIS_Y,
  ease,
  forwardKinematics,
  posterTime,
  racketFrontAt,
  sampleAnimation,
  validateAnimation,
  type Animation,
  type Figure,
  type FigureKey,
  type Pose,
  type Prop,
} from '@/lib/drills/motion';
import { DRAWING, frameSvg } from '@/lib/drills/svg';

/**
 * The drill animation runtime (docs/drills.md, playerz-figure/1): the iPhone
 * app ports this sampler and checks itself against fixtures built from it, so
 * these pin the formulas, not just the shape.
 */

/** Standing straight, feet flat: the rig's zero pose. */
const standing = (over: Partial<Pose> = {}): Pose => ({
  x: 0,
  y: STANDING_PELVIS_Y,
  facing: 1,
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
  ...over,
});

const key = (t: number, over: Partial<FigureKey> = {}): FigureKey => ({
  t,
  ...standing(),
  ...over,
});

/** A small valid loop: the player walks a metre forward and back; a ball rolls. */
function animation(over: Partial<Animation> = {}): Animation {
  return {
    format: 'playerz-figure/1',
    duration: 4,
    view: [-1, 5],
    surface: 'grass',
    props: [{ kind: 'wall', x: 4.5 }],
    figures: [{ role: 'player', racket: false, keys: [key(0), key(2, { x: 1 }), key(4)] }],
    balls: [
      {
        kind: 'football',
        keys: [
          { t: 0, x: 0.5, y: 0.11 },
          { t: 4, x: 0.5, y: 0.11 },
        ],
      },
    ],
    ...over,
  };
}

const close = (actual: [number, number], expected: [number, number]) => {
  expect(actual[0]).toBeCloseTo(expected[0], 9);
  expect(actual[1]).toBeCloseTo(expected[1], 9);
};

describe('easing', () => {
  it('is the doc’s four curves, and linear when absent', () => {
    expect(ease('linear', 0.25)).toBe(0.25);
    expect(ease(undefined, 0.3)).toBe(0.3);
    expect(ease('in', 0.5)).toBe(0.25);
    expect(ease('out', 0.5)).toBe(0.75);
    expect(ease('inOut', 0.25)).toBe(0.15625);
    expect(ease('inOut', 0.5)).toBe(0.5);
    for (const kind of ['linear', 'in', 'out', 'inOut'] as const) {
      expect(ease(kind, 0)).toBe(0);
      expect(ease(kind, 1)).toBe(1);
    }
  });
});

describe('forward kinematics', () => {
  it('stands straight: every joint on the pelvis line, flat feet on the ground', () => {
    const j = forwardKinematics(standing({ x: 1 }));
    close(j.pelvis, [1, 0.91]);
    close(j.neck, [1, 1.43]);
    close(j.shoulder, [1, 1.39]);
    close(j.head, [1, 1.6]);
    close(j.nearElbow, [1, 1.1]);
    close(j.nearWrist, [1, 0.84]);
    close(j.nearHand, [1, 0.81]);
    close(j.farHand, [1, 0.81]);
    close(j.nearKnee, [1, 0.47]);
    close(j.nearAnkle, [1, 0.04]);
    close(j.nearToe, [1.17, 0.04]);
    close(j.nearHeel, [0.95, 0.04]);
    close(j.farToe, [1.17, 0.04]);
    expect(j.racket).toBeUndefined();
  });

  it('follows the doc’s formulas for an angled, mirrored key (worked by hand)', () => {
    const j = forwardKinematics(
      standing({
        x: 2,
        y: 1,
        facing: -1,
        torso: 30,
        nearUpperArm: 90,
        nearForearm: 180,
        farUpperArm: -90,
        farForearm: 0,
        nearThigh: 90,
        nearShin: 0,
        nearFoot: 90,
        farThigh: 0,
        farShin: -60,
        farFoot: 30,
        racket: 90,
      }),
    );
    const h = Math.sqrt(3) / 2;
    // Local: shoulder = 0.48·(½, √3/2); facing −1 mirrors x about the pelvis.
    close(j.neck, [2 - 0.26, 1 + 0.52 * h]);
    close(j.shoulder, [2 - 0.24, 1 + 0.48 * h]);
    close(j.head, [2 - 0.26, 1 + 0.52 * h + 0.17]);
    // Near arm: upper arm horizontal forward, forearm straight up.
    close(j.nearElbow, [2 - 0.53, 1 + 0.48 * h]);
    close(j.nearWrist, [2 - 0.53, 1 + 0.48 * h + 0.26]);
    close(j.nearHand, [2 - 0.53, 1 + 0.48 * h + 0.29]);
    // Far arm: upper arm horizontal backward, forearm straight down.
    close(j.farElbow, [2 + 0.05, 1 + 0.48 * h]);
    close(j.farHand, [2 + 0.05, 1 + 0.48 * h - 0.29]);
    // Near leg: thigh horizontal forward, shin down, foot flat forward.
    close(j.nearKnee, [2 - 0.44, 1]);
    close(j.nearAnkle, [2 - 0.44, 1 - 0.43]);
    close(j.nearToe, [2 - 0.61, 0.57]);
    close(j.nearHeel, [2 - 0.39, 0.57]);
    // Far leg: shin 60° back, foot 30° from straight down.
    const ankle: [number, number] = [-0.43 * h, -0.44 - 0.43 / 2];
    close(j.farAnkle, [2 - ankle[0], 1 + ankle[1]]);
    close(j.farToe, [2 - (ankle[0] + 0.17 * 0.5), 1 + ankle[1] - 0.17 * h]);
    close(j.farHeel, [2 - (ankle[0] - 0.05 * 0.5), 1 + ankle[1] + 0.05 * h]);
    // Racket at 90 from the near hand: forward, which faces left.
    const hand = j.nearHand;
    close(j.racket!.grip, hand);
    close(j.racket!.butt, [hand[0] + 0.07, hand[1]]);
    close(j.racket!.throat, [hand[0] - 0.3, hand[1]]);
    close(j.racket!.head, [hand[0] - 0.46, hand[1]]);
    close(j.racket!.axis, [-1, 0]);
  });
});

describe('sampling', () => {
  it('answers a key exactly at its time', () => {
    const frame = sampleAnimation(animation(), 2);
    expect(frame.t).toBe(2);
    expect(frame.figures[0]!.key.x).toBe(1);
    expect(frame.figures[0]!.role).toBe('player');
    expect(frame.figures[0]!.facing).toBe(1);
    close(frame.figures[0]!.joints.pelvis, [1, 0.91]);
  });

  it('interpolates between keys in the eased fraction of the earlier key', () => {
    expect(sampleAnimation(animation(), 1).figures[0]!.key.x).toBeCloseTo(0.5, 12);
    const eased = animation({
      figures: [
        { role: 'player', racket: false, keys: [key(0, { ease: 'in' }), key(2, { x: 1 }), key(4)] },
      ],
    });
    expect(sampleAnimation(eased, 1).figures[0]!.key.x).toBeCloseTo(0.25, 12);
    // The second segment has no easing: linear back.
    expect(sampleAnimation(eased, 3).figures[0]!.key.x).toBeCloseTo(0.5, 12);
  });

  it('wraps t modulo the duration: the end is the start, and before 0 is the loop’s end', () => {
    const a = animation();
    expect(sampleAnimation(a, 4)).toEqual(sampleAnimation(a, 0));
    expect(sampleAnimation(a, 4).t).toBe(0);
    expect(sampleAnimation(a, 5).figures[0]!.key.x).toBeCloseTo(0.5, 12);
    expect(sampleAnimation(a, -1).t).toBe(3);
    expect(sampleAnimation(a, -1).figures[0]!.key.x).toBeCloseTo(0.5, 12);
  });

  it('flies a ball on its arc, hides it for a hidden segment, and turns it as it moves', () => {
    const a = animation({
      balls: [
        {
          kind: 'football',
          keys: [
            { t: 0, x: 0, y: 0.11, arc: 1 },
            { t: 2, x: 2, y: 0.11, hidden: true },
            { t: 4, x: 0, y: 0.11 },
          ],
        },
      ],
    });
    const mid = sampleAnimation(a, 1).balls[0]!;
    expect(mid.x).toBeCloseTo(1, 12);
    expect(mid.y).toBeCloseTo(0.11 + 1, 12); // 4 · arc · ½ · ½
    expect(mid.visible).toBe(true);
    expect(mid.rot).toBeCloseTo(-1 / BALL_RADIUS.football, 12);
    expect(sampleAnimation(a, 2).balls[0]!.visible).toBe(false);
    expect(sampleAnimation(a, 3).balls[0]!.visible).toBe(false);
    expect(sampleAnimation(a, 0).balls[0]!.visible).toBe(true);
  });

  it('a time that is not a finite number draws the first frame, not nothing', () => {
    const a = animation();
    for (const t of [NaN, Infinity, -Infinity]) {
      expect(sampleAnimation(a, t)).toEqual(sampleAnimation(a, 0));
    }
  });

  it('folds every time into [0, duration), even one that rounds onto the end', () => {
    const a = animation();
    // 4 − 1e-17 is 4 in floating point: the loop's start again, not its end.
    expect(sampleAnimation(a, -1e-17).t).toBe(0);
    expect(sampleAnimation(a, -1e-9).t).toBeLessThan(4);
    expect(sampleAnimation(a, -1e-9).t).toBeCloseTo(4, 8);
    expect(sampleAnimation(a, 8).t).toBe(0);
    expect(sampleAnimation(a, 1e6 + 1).t).toBeCloseTo(1, 6);
  });

  it('a loop of one segment samples everywhere', () => {
    const a = animation({
      figures: [{ role: 'player', racket: false, keys: [key(0), key(4)] }],
      balls: [],
    });
    expect(validateAnimation(a)).toEqual([]);
    expect(sampleAnimation(a, 2.5).figures[0]!.key).toEqual(sampleAnimation(a, 0).figures[0]!.key);
  });

  it('interpolates the racket only for a figure that holds one', () => {
    const a = animation({
      figures: [
        { role: 'player', racket: true, keys: [key(0, { racket: 90 }), key(4, { racket: 450 })] },
      ],
    });
    expect(sampleAnimation(a, 2).figures[0]!.key.racket).toBeCloseTo(270, 12);
    expect(sampleAnimation(animation(), 2).figures[0]!.key.racket).toBeUndefined();
  });
});

describe('validation', () => {
  it('a sound animation has no problems', () => {
    expect(validateAnimation(animation())).toEqual([]);
  });

  it('names a loop that is not seamless, but lets an angle come round by whole turns', () => {
    const a = animation();
    a.figures[0]!.keys[2]!.x = 0.2;
    a.figures[0]!.keys[2]!.torso = 3;
    expect(validateAnimation(a)).toEqual([
      'figures[0] does not loop: its last key differs from its first on x, torso',
    ]);
    const circling = animation({
      figures: [
        {
          role: 'player',
          racket: true,
          keys: [
            key(0, { racket: 90 }),
            key(2, { racket: 270, nearUpperArm: 180 }),
            key(4, { racket: 450, nearUpperArm: 360 }),
          ],
        },
      ],
    });
    expect(validateAnimation(circling)).toEqual([]);
  });

  it('times start at 0, increase, and end at the duration', () => {
    const a = animation();
    a.figures[0]!.keys[1]!.t = 0;
    a.balls[0]!.keys[1]!.t = 3.5;
    expect(validateAnimation(a)).toEqual([
      'figures[0].keys[1].t is not after keys[0].t',
      'balls[0].keys[1].t is not the duration, 4',
    ]);
  });

  it('a figure with a racket needs a racket angle on every key', () => {
    const a = animation();
    a.figures[0]!.racket = true;
    expect(validateAnimation(a)).toEqual([
      'figures[0].keys[0].racket is missing: the figure holds a racket',
      'figures[0].keys[1].racket is missing: the figure holds a racket',
      'figures[0].keys[2].racket is missing: the figure holds a racket',
    ]);
  });

  it('every joint stays above the ground, 30 samples a second', () => {
    const a = animation();
    a.figures[0]!.keys[1]!.y = 0.85; // feet 6 cm into the ground at t = 2
    const problems = validateAnimation(a);
    expect(problems).toContain(
      'figures[0].nearAnkle is -0.02 above the ground at 2 s; a foot needs at least 0.015',
    );
    expect(problems).toContain(
      'figures[0].farToe is -0.02 above the ground at 2 s; a foot needs at least 0.015',
    );
    expect(problems.every((p) => /Ankle|Toe|Heel/.test(p))).toBe(true);
  });

  it('a visible ball stays out of the ground; a hidden one may not', () => {
    const a = animation({
      balls: [
        {
          kind: 'football',
          keys: [
            { t: 0, x: 0.5, y: 0.05 },
            { t: 4, x: 0.5, y: 0.05 },
          ],
        },
      ],
    });
    expect(validateAnimation(a)).toEqual([
      "balls[0] is 0.05 above the ground at 0 s; a visible football's centre needs at least 0.095",
    ]);
    a.balls[0]!.keys[0]!.hidden = true;
    expect(validateAnimation(a)).toEqual([]);
  });

  it('the JSON is at most 32 KB', () => {
    const keys = Array.from({ length: 401 }, (_, i) =>
      key(i / 100, { x: i === 400 ? 0 : (i % 7) / 10 }),
    );
    const problems = validateAnimation(
      animation({ figures: [{ role: 'player', racket: false, keys }] }),
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^the animation is \d+ bytes of JSON; at most 32768$/);
  });

  it('names a racket angle on a figure without one, and keys at the same time', () => {
    const a = animation();
    a.figures[0]!.keys[1]!.racket = 90;
    a.balls[0]!.keys = [
      { t: 0, x: 0.5, y: 0.11 },
      { t: 0, x: 0.5, y: 0.11 },
      { t: 4, x: 0.5, y: 0.11 },
    ];
    expect(validateAnimation(a)).toEqual([
      'figures[0].keys[1].racket is set, but the figure holds no racket',
      'balls[0].keys[1].t is not after keys[0].t',
    ]);
  });

  it('names an unknown prop, a partner without a player and a number that is not one', () => {
    const a = animation({
      props: [{ kind: 'trampoline', x: 1 } as unknown as Prop],
      figures: [{ ...animation().figures[0]!, role: 'partner' }],
    });
    a.figures[0]!.keys[1]!.torso = NaN;
    expect(validateAnimation(a)).toEqual([
      'props[0].kind is not one of cone, disc, wall, goal, net, line, target, ladder, hurdle, basket: "trampoline"',
      '"figures" must hold exactly one player, not 0',
      'figures[0].keys[1].torso is not a number',
    ]);
  });

  it('holds feet to 0.015 and balls to their radius − 0.015, at t = i/30 exactly', () => {
    const sunk = (by: number) => {
      const a = animation();
      a.figures[0]!.keys[1]!.y = STANDING_PELVIS_Y - by;
      return validateAnimation(a);
    };
    // A flat foot's centre line is 0.04 up: 0.025 lower leaves exactly 0.015.
    expect(sunk(0.025)).toEqual([]);
    expect(sunk(0.0251).length).toBeGreaterThan(0);
    const ball = (y: number) =>
      validateAnimation(
        animation({
          balls: [
            {
              kind: 'tennis',
              keys: [
                { t: 0, x: 1, y },
                { t: 4, x: 1, y },
              ],
            },
          ],
        }),
      );
    // The tennis ball's radius is 0.065: its centre may sink to 0.05.
    expect(BALL_RADIUS.tennis).toBe(0.065);
    expect(ball(0.05)).toEqual([]);
    expect(ball(0.0499)).toHaveLength(1);
    // The check samples t = i/30: a dip that lasts only between two samples is not seen.
    const dip = (at: number) => {
      const a = animation();
      a.figures[0]!.keys = [key(0), key(at - 0.004), key(at, { y: 0.8 }), key(at + 0.004), key(4)];
      return validateAnimation(a).length;
    };
    expect(dip(0.5)).toBeGreaterThan(0);
    expect(dip(0.51)).toBe(0);
  });

  it('names a wrong format and the limits of the frame', () => {
    expect(validateAnimation({ ...animation(), format: 'playerz-figure/2' })).toEqual([
      '"format" is not playerz-figure/1: "playerz-figure/2"',
    ]);
    expect(
      validateAnimation({ ...animation(), duration: 13, view: [0, 40], surface: 'ice' }),
    ).toEqual(
      expect.arrayContaining([
        '"duration" must be 3 to 12 seconds: 13',
        '"view" must be [xMin, xMax], 3 to 30 m wide: [0,40]',
        '"surface" is not one of grass, turf, clay, hard, indoor: "ice"',
      ]),
    );
    expect(validateAnimation('nope')).toEqual(['the animation is not a JSON object']);
  });

  it('exactly one player, at most one partner', () => {
    const one = animation().figures[0]!;
    expect(validateAnimation(animation({ figures: [one, { ...one }] }))).toEqual([
      '"figures" must hold exactly one player, not 2',
    ]);
    expect(validateAnimation(animation({ figures: [one, { ...one, role: 'partner' }] }))).toEqual(
      [],
    );
  });

  it('props sit near the view, keys hold known fields, cues index the steps', () => {
    const a = animation({
      props: [{ kind: 'cone', x: 9 }],
      cues: [
        { t: 0, step: 0 },
        { t: 1, step: 3 },
      ],
    });
    (a.figures[0]!.keys[1] as unknown as Record<string, unknown>).elbow = 3;
    expect(validateAnimation(a, { steps: 3 })).toEqual([
      'props[0].x is outside the view ± 2 m: 9',
      'figures[0].keys[1] has a field the format does not know: elbow',
      'cues[1].step is 3, but the drill has 3 steps',
    ]);
  });
});

describe('the racket: its hand and its layer', () => {
  /** Arms apart, so the two hands are far from each other: the worked example's. */
  const arms = (over: Partial<Pose> = {}): Pose =>
    standing({
      x: 2,
      y: 1,
      facing: -1,
      torso: 30,
      nearUpperArm: 90,
      nearForearm: 180,
      farUpperArm: -90,
      farForearm: 0,
      racket: 90,
      ...over,
    });

  it('hangs a far-hand racket from the far hand: G is that hand’s centre (worked by hand)', () => {
    const h = Math.sqrt(3) / 2;
    const j = forwardKinematics(arms(), 'far');
    // The far hand: upper arm horizontal backward, forearm straight down.
    const grip: [number, number] = [2 + 0.05, 1 + 0.48 * h - 0.29];
    close(j.farHand, grip);
    close(j.racket!.grip, grip);
    // Racket at 90, forward, which faces left: d = (−1, 0).
    close(j.racket!.butt, [grip[0] + RACKET.butt, grip[1]]);
    close(j.racket!.throat, [grip[0] - RACKET.throat, grip[1]]);
    close(j.racket!.head, [grip[0] - RACKET.head, grip[1]]);
    close(j.racket!.axis, [-1, 0]);
    // The body does not change with the hand, and near is the default.
    const near = forwardKinematics(arms());
    expect(forwardKinematics(arms(), 'near')).toEqual(near);
    close(near.racket!.grip, near.nearHand);
    const { racket: _far, ...body } = j;
    const { racket: _near, ...nearBody } = near;
    expect(body).toEqual(nearBody);
  });

  it('samples a figure’s racket from the hand `racketHand` names', () => {
    const figure: Figure = {
      role: 'partner',
      racket: true,
      racketHand: 'far',
      keys: [key(0, arms()), key(4, arms())],
    };
    const frame = sampleAnimation(animation({ figures: [animation().figures[0]!, figure] }), 1.5)
      .figures[1]!;
    close(frame.joints.racket!.grip, frame.joints.farHand);
    expect(frame.joints.racket!.grip).not.toEqual(frame.joints.nearHand);
  });

  /** A near- or far-hand figure whose key at 1 s says `racketFront`, and the next at 2 s nothing. */
  const layered = (racketHand: 'near' | 'far' | undefined, front: boolean | undefined): Figure => ({
    role: 'player',
    racket: true,
    ...(racketHand ? { racketHand } : {}),
    keys: [
      key(0, { racket: 90 }),
      key(1, { racket: 120, ...(front === undefined ? {} : { racketFront: front }) }),
      key(2, { racket: 150 }),
      key(4, { racket: 90 }),
    ],
  });

  it('draws it in front for a near hand and behind for a far hand when no key says', () => {
    for (const t of [0, 0.5, 1, 1.5, 2, 3.99]) {
      expect(racketFrontAt(layered(undefined, undefined), t)).toBe(true);
      expect(racketFrontAt(layered('near', undefined), t)).toBe(true);
      expect(racketFrontAt(layered('far', undefined), t)).toBe(false);
    }
  });

  it('a key’s racketFront holds for the segment that starts at it, whole, and no further', () => {
    for (const hand of ['near', 'far'] as const) {
      const override = hand === 'near' ? false : true;
      const figure = layered(hand, override);
      const at = (t: number) => racketFrontAt(figure, t);
      // Discrete: the start key decides, at its own time and all the way to the next key.
      expect(at(0.999)).toBe(!override);
      expect(at(1)).toBe(override);
      expect(at(1.001)).toBe(override);
      expect(at(1.5)).toBe(override);
      expect(at(1.999)).toBe(override);
      // The next key names none: the hand's default again.
      expect(at(2)).toBe(!override);
      const frame = sampleAnimation(animation({ figures: [figure] }), 1.5).figures[0]!;
      expect(frame.racketFront).toBe(override);
    }
  });

  it('reports the layer in the frame only for a figure that holds a racket', () => {
    const plain = sampleAnimation(animation(), 1).figures[0]!;
    expect('racketFront' in plain).toBe(false);
    const held = sampleAnimation(animation({ figures: [layered('far', undefined)] }), 1)
      .figures[0]!;
    expect(Object.keys(held)).toEqual(['role', 'facing', 'racketFront', 'key', 'joints']);
    expect(held.racketFront).toBe(false);
  });

  it('validates the hand and the layer: only with a racket, and of the right kind', () => {
    expect(validateAnimation(animation({ figures: [layered('far', true)] }))).toEqual([]);
    const a = animation();
    (a.figures[0] as Figure).racketHand = 'far';
    a.figures[0]!.keys[1]!.racketFront = true;
    expect(validateAnimation(a)).toEqual([
      'figures[0].racketHand is set, but the figure holds no racket',
      'figures[0].keys[1].racketFront is set, but the figure holds no racket',
    ]);
    const b = animation({ figures: [layered('near', false)] });
    (b.figures[0] as unknown as Record<string, unknown>).racketHand = 'left';
    (b.figures[0]!.keys[2] as unknown as Record<string, unknown>).racketFront = 'yes';
    expect(validateAnimation(b)).toEqual([
      'figures[0].racketHand must be near or far: "left"',
      'figures[0].keys[2].racketFront must be true or false',
    ]);
  });

  it('a last key’s racketFront starts no segment, so the loop’s seam ignores it', () => {
    const figure = layered('near', undefined);
    figure.keys[3]!.racketFront = false;
    expect(validateAnimation(animation({ figures: [figure] }))).toEqual([]);
    expect(racketFrontAt(figure, 3.99)).toBe(true);
    expect(sampleAnimation(animation({ figures: [figure] }), 4).figures[0]!.racketFront).toBe(true);
  });
});

describe('the poster frame', () => {
  it('is 0.4 · duration unless the animation names one', () => {
    expect(posterTime(animation())).toBe(0.4 * 4);
    expect(posterTime(animation({ poster: 2.5 }))).toBe(2.5);
    expect(posterTime(animation({ poster: 0 }))).toBe(0);
  });

  it('must be a time in [0, duration)', () => {
    for (const poster of [0, 1.25, 3.999]) {
      expect(validateAnimation(animation({ poster }))).toEqual([]);
    }
    for (const poster of [4, -0.1, 7, NaN, '1' as unknown as number]) {
      expect(validateAnimation(animation({ poster }))).toEqual([
        `"poster" must be a time in [0, duration): ${JSON.stringify(poster) ?? String(poster)}`,
      ]);
    }
  });
});

describe('one frame as SVG', () => {
  const parse = (svg: string) => new DOMParser().parseFromString(svg, 'image/svg+xml');

  it('is a well-formed SVG of the asked size, the player in the brand gradient', () => {
    const svg = frameSvg(animation(), 1, { width: 340, height: 191, id: 'card' });
    const doc = parse(svg);
    expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
    const root = doc.documentElement;
    expect(root.tagName).toBe('svg');
    expect(root.getAttribute('width')).toBe('340');
    expect(root.getAttribute('viewBox')).toBe('0 0 340 191');
    const gradient = doc.getElementById('card-figure0')!;
    const stops = [...gradient.getElementsByTagName('stop')].map((s) =>
      s.getAttribute('stop-color'),
    );
    expect(stops).toEqual([...COLORS.player]);
    // The stage first, then the ground band.
    expect(root.getElementsByTagName('rect')[0]!.getAttribute('fill')).toBe(COLORS.stage);
  });

  it('paints in the doc’s order: stage, ground, props, shadows, far limbs, near arm, racket, ball', () => {
    const a = animation({
      figures: [
        { role: 'player', racket: true, keys: [key(0, { racket: 90 }), key(4, { racket: 90 })] },
      ],
    });
    const svg = frameSvg(a, 0, { width: 390, height: 219 });
    const at = [
      `fill="${COLORS.stage}"`, // the stage
      'url(#drill-ground)', // the ground band
      `fill="${COLORS.wall}"`, // the wall
      'url(#drill-shade)', // the shadows
      '<g opacity="0.5">', // the far arm and leg, one layer at 50 %
      `<g stroke="${COLORS.stage}">`, // the near arm's outline, over the body
      `stroke="${COLORS.racketGrip}"`, // the racket
      `fill="${COLORS.football}"`, // the ball, last
    ].map((needle) => svg.indexOf(needle));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((x, y) => x - y)).toEqual(at);
  });

  it('draws a racket and a tennis ball, and a partner in lavender', () => {
    const a = animation({
      figures: [
        { role: 'player', racket: true, keys: [key(0, { racket: 90 }), key(4, { racket: 90 })] },
        {
          role: 'partner',
          racket: false,
          keys: [key(0, { x: 3, facing: -1 }), key(4, { x: 3, facing: -1 })],
        },
      ],
      balls: [
        {
          kind: 'tennis',
          keys: [
            { t: 0, x: 1, y: 1 },
            { t: 4, x: 1, y: 1 },
          ],
        },
      ],
    });
    const doc = parse(frameSvg(a, 0, { width: 390, height: 219 }));
    expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
    const partner = doc.getElementById('drill-figure1')!;
    expect(
      [...partner.getElementsByTagName('stop')].map((s) => s.getAttribute('stop-color')),
    ).toEqual([...COLORS.partner]);
    expect(
      [...doc.getElementsByTagName('circle')].some((c) => c.getAttribute('fill') === COLORS.tennis),
    ).toBe(true);
    expect(
      [...doc.getElementsByTagName('path')].some(
        (p) => p.getAttribute('stroke') === COLORS.racketFrame,
      ),
    ).toBe(true);
  });

  it('draws the racket behind the torso, dimmer, when its layer says so', () => {
    const racket = (front: boolean): Animation =>
      animation({
        figures: [
          {
            role: 'player',
            racket: true,
            keys: [key(0, { racket: 90, racketFront: front }), key(4, { racket: 90 })],
          },
        ],
      });
    const order = (svg: string) =>
      [
        '<g opacity="0.5">', // the far arm and leg
        `stroke-width="${String(Math.round(0.16 * 65 * 100) / 100)}"`, // the torso, 0.16 at 65 px a metre
        `<g stroke="${COLORS.stage}">`, // the near arm's outline
        `stroke="${COLORS.racketGrip}"`, // the racket
      ].map((needle) => svg.indexOf(needle));
    const behind = frameSvg(racket(false), 0, { width: 390, height: 219 });
    const [far, torso, outline, grip] = order(behind);
    expect(far! < grip! && grip! < torso! && torso! < outline!).toBe(true);
    expect(behind).toContain(`<g opacity="${DRAWING.racketBehind}">`);
    expect(DRAWING.racketBehind).toBe(0.6);
    const front = frameSvg(racket(true), 0, { width: 390, height: 219 });
    const after = order(front);
    expect(after[2]! < after[3]!).toBe(true);
    expect(front).not.toContain(`<g opacity="${DRAWING.racketBehind}">`);
  });

  it('draws a tennis ball on its halo, and a football without one', () => {
    const tennis = animation({
      balls: [
        {
          kind: 'tennis',
          keys: [
            { t: 0, x: 1, y: 1 },
            { t: 4, x: 1, y: 1 },
          ],
        },
      ],
    });
    // 390 px over 6 m: 65 px a metre.
    const svg = frameSvg(tennis, 0, { width: 390, height: 219, id: 'h' });
    const doc = parse(svg);
    const halo = doc.getElementById('h-halo')!;
    expect(halo.tagName).toBe('radialGradient');
    expect(
      [...halo.getElementsByTagName('stop')].map((s) => [
        s.getAttribute('offset'),
        s.getAttribute('stop-color'),
        s.getAttribute('stop-opacity'),
      ]),
    ).toEqual([
      ['0', COLORS.tennis, '0.25'],
      ['1', COLORS.tennis, '0'],
    ]);
    const disc = [...doc.getElementsByTagName('circle')].find(
      (c) => c.getAttribute('fill') === 'url(#h-halo)',
    )!;
    expect(Number(disc.getAttribute('r'))).toBeCloseTo(2.2 * 0.065 * 65, 1);
    expect(disc.getAttribute('cx')).toBe(String(2 * 65));
    expect(disc.getAttribute('cy')).toBe(String(Math.round((0.8 * 219 - 65) * 100) / 100));
    // Under the ball: the halo, then the ball's own group.
    expect(svg.indexOf('url(#h-halo)"/>')).toBeLessThan(svg.indexOf(`fill="${COLORS.tennis}"/>`));
    expect(DRAWING.haloRadius).toBe(2.2);
    expect(DRAWING.haloOpacity).toBe(0.25);
    const football = frameSvg(animation(), 0, { width: 390, height: 219, id: 'h' });
    expect(football).not.toContain('halo');
  });
});
