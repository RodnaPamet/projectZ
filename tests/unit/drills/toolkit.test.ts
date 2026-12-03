/** @jest-environment node */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import {
  RIG,
  forwardKinematics,
  posterTime,
  sampleAnimation,
  validateAnimation,
  type Animation,
  type Point,
} from '@/lib/drills/motion';

import fbWallPass from '../../../scripts/drills/anim/football/fb-wall-pass';
import tnWallForehand from '../../../scripts/drills/anim/tennis/tn-wall-forehand';
import {
  contractAnimation,
  drillProblems,
  formatJson,
  goldenSamples,
  rounded,
} from '../../../scripts/drills/content';
import {
  armNotes,
  armTo,
  ballAt,
  footToBall,
  freeArm,
  groundFoot,
  heelDown,
  jointProblems,
  jointsOf,
  legTo,
  racketArm,
  racketFrontOf,
  racketTo,
  swapSides,
  sweetSpot,
  toeDown,
  type Pose,
} from '../../../scripts/drills/ik';
import {
  drill,
  footSkate,
  framingWarning,
  jointReport,
  speedReport,
} from '../../../scripts/drills/kit';
import {
  backhandBack,
  backhandContact,
  backhandFinish,
  catalogue,
  forehandBack,
  forehandContact,
  overhead,
  passContact,
  passFollow,
  passPlant,
  ready,
  serveDrop,
  serveTrophy,
  tennisReady,
  volleyPunch,
} from '../../../scripts/drills/poses';

/**
 * The drill authoring toolkit (scripts/drills/): 22 more drills are animated
 * with it, so the IK, the kit's timelines and the content rules are pinned
 * here, and the two sample drills are held to the validator and to planted
 * feet that do not slide.
 */

const base = (over: Partial<Pose> = {}): Pose => ({
  x: 0,
  y: 0.86,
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

const close = (actual: readonly number[], expected: readonly number[], digits = 9) => {
  expect(actual[0]).toBeCloseTo(expected[0]!, digits);
  expect(actual[1]).toBeCloseTo(expected[1]!, digits);
};

describe('IK', () => {
  it('puts an ankle on its target, the knee bending forward, for either facing', () => {
    for (const facing of [1, -1] as const) {
      const target: [number, number] = [0.25 * facing, 0.12];
      const j = forwardKinematics(legTo(base({ facing }), 'near', target));
      close(j.nearAnkle, target);
      // The knee is in front of the line from hip to ankle.
      const forward = (j.nearKnee[0] - j.pelvis[0]) * facing;
      expect(forward).toBeGreaterThan((target[0] * facing) / 2);
    }
  });

  it('plants a flat foot on the ground', () => {
    const p = groundFoot(base(), 'far', -0.1);
    const j = forwardKinematics(p);
    close(j.farAnkle, [-0.1, RIG.sole]);
    expect(p.farFoot).toBe(90);
    close(j.farToe, [0.07, RIG.sole]);
  });

  it('puts a hand on its target with a natural elbow', () => {
    const p = armTo(base(), 'near', [0.35, 1.1]);
    close(forwardKinematics(p).nearHand, [0.35, 1.1]);
    expect(p.nearForearm - p.nearUpperArm).toBeGreaterThanOrEqual(0);
    expect(p.nearForearm - p.nearUpperArm).toBeLessThanOrEqual(180);
  });

  it('puts the racket head where the ball is met', () => {
    const p = racketTo(base(), [0.8, 0.95], 94);
    close(sweetSpot(p), [0.8, 0.95]);
    expect(p.racket).toBe(94);
  });

  it('a target out of reach is a clear error, not a pose', () => {
    expect(() => legTo(base(), 'near', [0.6, 0])).toThrow(
      /legTo near ankle \(0\.600, 0\.000\): the target is 1\.0\d+ m away and the limb reaches 0\.87 m/,
    );
    expect(() => armTo(base(), 'far', [0, 2.5])).toThrow(/limb reaches 0\.58 m/);
  });

  it('places a ball against each surface, and the foot back against a ball', () => {
    const p = legTo(base(), 'near', [0.1, 0.09]);
    const ankle = forwardKinematics(p).nearAnkle;
    close(ballAt(p, 'near', 'inside'), [ankle[0] + 0.16, ankle[1] + 0.02]);
    const mirrored = legTo(base({ facing: -1 }), 'near', [-0.1, 0.09]);
    close(ballAt(mirrored, 'near', 'inside'), [-0.1 - 0.16, 0.11]);
    for (const surface of ['laces', 'inside', 'sole', 'toe'] as const) {
      const ball: [number, number] = [0.3, 0.2];
      close(
        ballAt(footToBall({ ...p, nearFoot: 60 }, 'near', surface, ball), 'near', surface),
        ball,
      );
    }
    const thigh = base({ nearThigh: 90 });
    const on = ballAt(thigh, 'near', 'thigh');
    expect(on[1]).toBeCloseTo(0.86 + 0.0625 + 0.11, 9);
  });

  it('joint limits name an impossible leg and pass a believable one', () => {
    expect(jointProblems(ready(0))).toEqual([]);
    expect(jointProblems(base({ nearThigh: -16, nearShin: -60, nearFoot: 112 }))).toEqual([
      'near ankle is 172°, outside 20…130',
    ]);
    expect(jointProblems(base({ farThigh: 10, farShin: 30 }))).toEqual([
      'far knee is -20°, outside -3…160',
    ]);
  });

  it('every pose of the library builds, stands on the ground and keeps its joints', () => {
    for (const entry of catalogue()) {
      const j = forwardKinematics(entry.pose);
      const feet = [j.nearAnkle, j.nearToe, j.nearHeel, j.farAnkle, j.farToe, j.farHeel].map(
        (p) => p[1],
      );
      expect(Math.min(...feet)).toBeGreaterThanOrEqual(0.015);
      expect(jointProblems(entry.pose)).toEqual([]);
    }
  });
});

describe('IK, solved and then checked by forward kinematics', () => {
  const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  /** Targets spread over a ring around a point: a sunflower, the same every run. */
  const ring = (centre: Point, n: number, rMin: number, rMax: number): Point[] =>
    Array.from({ length: n }, (_, i) => {
      const a = (i * 137.50776 * Math.PI) / 180;
      const r = rMin + ((i * 0.6180339887) % 1) * (rMax - rMin);
      return [centre[0] + r * Math.cos(a), centre[1] + r * Math.sin(a)];
    });
  const sides = ['near', 'far'] as const;

  it('lands an ankle anywhere the leg reaches, the knee bending forward, the turn kept', () => {
    const misses: string[] = [];
    for (const facing of [1, -1] as const)
      for (const side of sides)
        for (const thigh of [0, 400, -330]) {
          const pose = base({ facing, x: 0.3, [`${side}Thigh`]: thigh });
          for (const target of ring([0.3, 0.86], 80, 0.04, 0.869)) {
            const q = legTo(pose, side, target);
            const j = forwardKinematics(q);
            const knee = q[`${side}Thigh`] - q[`${side}Shin`];
            if (dist(side === 'near' ? j.nearAnkle : j.farAnkle, target) > 1e-9)
              misses.push(`${side} ${facing} misses ${target.join(',')}`);
            if (knee < 0 || knee > 180) misses.push(`${side} knee bends ${knee}`);
            if (Math.abs(q[`${side}Thigh`] - thigh) > 180) misses.push(`${side} thigh spun`);
          }
        }
    expect(misses).toEqual([]);
  });

  it('lands a hand anywhere the arm reaches, the elbow bending the natural way', () => {
    const misses: string[] = [];
    for (const facing of [1, -1] as const)
      for (const side of sides) {
        const pose = base({ facing, x: -0.2, torso: 14 });
        const shoulder = forwardKinematics(pose).shoulder;
        for (const target of ring(shoulder, 80, 0.03, 0.579)) {
          const q = armTo(pose, side, target);
          const j = forwardKinematics(q);
          const elbow =
            side === 'near' ? q.nearForearm - q.nearUpperArm : q.farForearm - q.farUpperArm;
          if (dist(side === 'near' ? j.nearHand : j.farHand, target) > 1e-9)
            misses.push(`${side} ${facing} misses ${target.join(',')}`);
          if (elbow < 0 || elbow > 180) misses.push(`${side} elbow bends ${elbow}`);
        }
      }
    expect(misses).toEqual([]);
  });

  it('puts the racket head, a toe, a heel and a flat foot exactly where asked', () => {
    for (const facing of [1, -1] as const) {
      const pose = base({ facing, x: 1 });
      for (const racket of [-50, 94, 222, 454]) {
        // A hand the arm reaches, the head 0.46 out along the racket from it.
        const r = (racket * Math.PI) / 180;
        const head: Point = [1 + facing * (0.35 + 0.46 * Math.sin(r)), 1.15 - 0.46 * Math.cos(r)];
        const q = racketTo(pose, head, racket);
        expect(dist(sweetSpot(q), head)).toBeLessThan(1e-9);
        expect(q.racket).toBe(racket);
      }
      const toe = toeDown(pose, 'near', 1 + facing * 0.2, 55);
      expect(dist(forwardKinematics(toe).nearToe, [1 + facing * 0.2, RIG.sole])).toBeLessThan(1e-9);
      const heel = heelDown(pose, 'far', 1 - facing * 0.1, 112);
      expect(dist(forwardKinematics(heel).farHeel, [1 - facing * 0.1, RIG.sole])).toBeLessThan(
        1e-9,
      );
      const flat = groundFoot(pose, 'far', 0.9);
      expect(dist(forwardKinematics(flat).farAnkle, [0.9, RIG.sole])).toBeLessThan(1e-9);
    }
  });

  it('refuses what it cannot solve, saying why', () => {
    expect(() => legTo(base(), 'near', [0, 0.85])).toThrow(/too close to fold the limb/);
    expect(() => armTo(base({ facing: 0.4 }), 'near', [0.3, 1.2])).toThrow(
      /armTo near hand \(0\.300, 1\.200\): the pose faces 0\.4; IK needs 1 or -1/,
    );
    expect(() => legTo(base(), 'far', [NaN, 0.1])).toThrow(/the target is not a point/);
  });

  it('notes an elbow the picture shows bent back or folded flat, and passes a natural one', () => {
    expect(armNotes(ready(0))).toEqual([]);
    expect(armNotes(base({ nearUpperArm: 30, nearForearm: 0 }))).toEqual([
      "near elbow bends back 30° in the picture: right only for an arm out of the picture's plane (a serve's trophy)",
    ]);
    expect(armNotes(base({ farUpperArm: -10, farForearm: 160 }))).toEqual([
      'far elbow folds 170°, flatter than an arm folds',
    ]);
    // Whole turns do not count: 380 is 20.
    expect(armNotes(base({ nearUpperArm: 0, nearForearm: 380 }))).toEqual([]);
  });
});

describe('the racket in either hand', () => {
  const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  it('racketTo moves the arm that holds it and sweetSpot reads that hand, for either facing', () => {
    for (const facing of [1, -1] as const) {
      for (const racketHand of ['near', 'far'] as const) {
        const pose: Pose = { ...base({ facing, x: 1 }), racketHand };
        const r = (94 * Math.PI) / 180;
        const head: Point = [1 + facing * (0.35 + 0.46 * Math.sin(r)), 1.15 - 0.46 * Math.cos(r)];
        const q = racketTo(pose, head, 94);
        expect(dist(sweetSpot(q), head)).toBeLessThan(1e-9);
        // The other arm has not moved.
        const free = freeArm(q);
        expect(q[`${free}UpperArm`]).toBe(pose[`${free}UpperArm`]);
        expect(q[`${free}Forearm`]).toBe(pose[`${free}Forearm`]);
        expect(racketArm(q)).toBe(racketHand);
        expect(jointsOf(q).racket!.grip).toEqual(jointsOf(q)[`${racketHand}Hand`]);
      }
    }
  });

  it('swapSides relabels every limb, moves the racket to the other hand and flips its layer', () => {
    const near = forehandContact(0.4, { facing: -1 });
    const far = swapSides(near);
    expect(far.racketHand).toBe('far');
    expect(racketFrontOf(near)).toBe(true);
    expect(racketFrontOf(far)).toBe(false);
    // The far hand's default layer is behind: nothing written.
    expect('racketFront' in far).toBe(false);
    expect(far.farUpperArm).toBe(near.nearUpperArm);
    expect(far.nearThigh).toBe(near.farThigh);
    // The joints do not move: only which limb is drawn in front does.
    const a = jointsOf(near);
    const b = jointsOf(far);
    expect(b.racket).toEqual(a.racket);
    expect(b.farHand).toEqual(a.nearHand);
    expect(b.nearAnkle).toEqual(a.farAnkle);
    expect(swapSides(far)).toEqual({ ...near, racketHand: 'near' });
    // A layer that is not the new hand's default is written out.
    expect(swapSides({ ...near, racketFront: false }).racketFront).toBe(true);
    // Without a racket only the limbs swap.
    const kick = swapSides(passContact(0));
    expect('racketHand' in kick).toBe(false);
  });

  it('the pose library’s far-hand strokes are the near-hand strokes seen from the other side', () => {
    const far = { facing: -1, racketHand: 'far' } as const;
    for (const stroke of [forehandBack, forehandContact, volleyPunch, overhead, tennisReady]) {
      const partner = stroke(8, far);
      const mirrored = stroke(8, { facing: -1 });
      expect(partner.racketHand).toBe('far');
      expect(sweetSpot(partner)).toEqual(sweetSpot(mirrored));
      expect(jointProblems(partner)).toEqual([]);
    }
    // `near` and `far` still name the feet the camera sees: the near foot lands where asked.
    const placed = forehandContact(8, { ...far, near: 7.68 });
    expect(forwardKinematics(placed).nearAnkle[0]).toBeCloseTo(7.68, 9);
  });

  it('the two-handed backhand goes behind the body and the serve drops behind the back', () => {
    const far = { facing: -1, racketHand: 'far' } as const;
    // The take-back is on the backhand side: behind for the player, in front for the partner.
    expect(racketFrontOf(backhandBack(0))).toBe(false);
    expect(racketFrontOf(backhandBack(0, far))).toBe(true);
    // The contact is in front for either hand; the finish over the racket side's shoulder.
    expect(racketFrontOf(backhandContact(0))).toBe(true);
    expect(racketFrontOf(backhandContact(0, far))).toBe(true);
    expect(racketFrontOf(backhandFinish(0))).toBe(true);
    // Behind the back is not a side of the body: behind for either hand.
    expect(racketFrontOf(serveDrop(0))).toBe(false);
    expect(racketFrontOf(serveDrop(0, far))).toBe(false);
    expect(racketFrontOf(serveTrophy(0))).toBe(true);
    // Both hands on the grip in the take-back: the free hand just above the racket hand.
    const back = backhandBack(0);
    const j = jointsOf(back);
    expect(Math.hypot(j.farHand[0] - j.nearHand[0], j.farHand[1] - j.nearHand[1])).toBeCloseTo(
      0.09,
      9,
    );
  });
});

describe('the kit', () => {
  it('writes keys, closes the loop by the nearest turn, and moves planted feet nowhere', () => {
    const d = drill({ duration: 3, view: [-1, 3], surface: 'turf' });
    const start = ready(0);
    const shifted = groundFoot(groundFoot({ ...ready(0.12), y: 0.78 }, 'near', 0.14), 'far', -0.1);
    d.player().at(0, start).move(1.5, shifted, { keys: 3 }).loop({ keys: 3 });
    const anim = d.build();
    expect(validateAnimation(anim)).toEqual([]);
    expect(footSkate(anim)).toEqual([]);
    expect(anim.figures[0]!.keys[0]).toMatchObject({ t: 0, x: 0, facing: 1 });
    expect(anim.figures[0]!.keys.at(-1)!.t).toBe(3);
  });

  it('closes a racket that circled once without spinning it back', () => {
    const d = drill({ duration: 3, view: [-1, 3], surface: 'hard' });
    const p = d.player({ racket: true });
    p.at(0, { ...ready(0), racket: 100 })
      .at(1, { ...ready(0), racket: 300 })
      .at(2, { ...ready(0), racket: 430 })
      .loop();
    expect(d.build().figures[0]!.keys.at(-1)!.racket).toBe(460);
  });

  it('a move keeps its easing: one segment carries it, in-betweens leave and arrive at rest', () => {
    const d = drill({ duration: 3, view: [-1, 3], surface: 'turf' });
    const a = ready(0);
    const b = { ...ready(0), torso: 30, nearUpperArm: 60 };
    d.player()
      .at(0, a)
      .move(1, b, { keys: 0, ease: 'out' })
      .move(2, a, { keys: 2 })
      .move(2.5, b, { keys: 1, ease: 'linear' })
      .move(3, a, { keys: 1, ease: 'in' });
    const keys = d.build().figures[0]!.keys;
    expect(keys.map((k) => [k.t, k.ease ?? 'linear'])).toEqual([
      [0, 'out'],
      [1, 'in'],
      [1.3333, 'linear'],
      [1.6667, 'out'],
      [2, 'linear'],
      [2.25, 'linear'],
      [2.5, 'in'],
      [2.75, 'linear'],
      [3, 'linear'],
    ]);
    // The in-betweens sit on the eased curve: inOut at 1/3 is 7/27 of the way.
    expect(keys[2]!.torso).toBeCloseTo(30 - 8 * (7 / 27) * 1, 3);
    expect(validateAnimation(d.build())).toEqual([]);
  });

  it('a turn is one segment, and two key times the rounding would merge are refused', () => {
    const d = drill({ duration: 3, view: [-1, 3], surface: 'turf' });
    const p = d.player().at(0, ready(0));
    expect(() => p.move(1, ready(0, { facing: -1 }))).toThrow(/a turn is one segment/);
    p.move(1, ready(0, { facing: -1 }), { keys: 0 });
    expect(p.keys.at(-1)!.facing).toBe(-1);
    p.at(1.20004, ready(0, { facing: -1 }));
    expect(() => p.at(1.20003, ready(0, { facing: -1 }))).toThrow(/not after the last one/);
    expect(() => d.player().at(0.5, ready(0))).toThrow(/the first key must be at 0 s/);
    expect(() => d.player().at(0, { ...ready(0), torso: NaN })).toThrow(/torso is NaN/);
  });

  it('lifts a swinging foot clear of the ground at its in-betweens', () => {
    // From cocked back to the ball: angles alone dip the toe into the grass.
    const from = passPlant(0.78, { far: 0.94 });
    const to = passContact(0.8, { ball: [1, 0.11], far: 0.94 });
    const air = (clear: number) => {
      const d = drill({ duration: 3, view: [-1, 3], surface: 'grass' });
      d.player().at(0, from).move(0.3, to, { keys: 3, ease: 'linear', clear });
      return d
        .build()
        .figures[0]!.keys.slice(1, 4)
        .map((k) => {
          const j = forwardKinematics(k);
          return Math.min(j.nearToe[1], j.nearHeel[1], j.nearAnkle[1]) - RIG.sole;
        });
    };
    expect(Math.min(...air(0))).toBeLessThan(0.01);
    expect(Math.min(...air(0.02))).toBeGreaterThan(0.02 - 1e-3);
  });

  it('keeps a stepping foot inside what an ankle bends', () => {
    // Down from a follow-through: the foot angle blends while IK turns the
    // shin, which bent this ankle to 133° before the kit kept it in range.
    const set = ready(0.74, { near: 0.6, far: 0.94 });
    const d = drill({ duration: 3, view: [-1, 3], surface: 'grass' });
    d.player()
      .at(0, passFollow(0.86, { far: 0.94 }))
      .move(0.65, set, { keys: 4, lift: 0.04 })
      .loop({ keys: 4, lift: 0.04 });
    expect(jointReport(d.build()).problems).toEqual([]);
  });

  it('reports joints over time and speeds as one strip a part', () => {
    const d = drill({ duration: 3, view: [-1, 3], surface: 'turf' });
    const bent = { ...ready(0), nearThigh: 10, nearShin: 40 }; // a knee bent back 30°
    d.player().at(0, ready(0)).at(1, bent).at(2, bent).loop();
    const report = jointReport(d.build());
    expect(report.problems).toEqual([
      // Keys interpolate: the bend crosses −3° at 0.68 s on the way in, 2.32 s on the way out.
      'figures[0] near knee reaches -30°, outside -3…160, 0.70–2.30 s',
    ]);
    const strips = speedReport(d.build());
    expect(strips).toHaveLength(4);
    expect(strips[0]).toMatch(/^ {2}figures\[0\] pelvis +.{60} \d+\.\d m\/s$/u);
  });

  it('a far-hand figure takes far-hand poses only, and writes only the layers that differ', () => {
    const far = { facing: -1, racketHand: 'far' } as const;
    const d = drill({ duration: 3, view: [-1, 8], surface: 'hard' });
    d.player({ racket: true }).at(0, tennisReady(0)).loop();
    const q = d.partner({ racket: true, racketHand: 'far' });
    expect(() => q.at(0, tennisReady(6, { facing: -1 }))).toThrow(
      /the pose holds the racket in the near hand and the figure in the far: build it with racketHand: 'far'/,
    );
    q.at(0, tennisReady(6, far)).at(1, backhandBack(6, far)).at(2, forehandContact(6, far)).loop();
    const anim = d.build();
    // Keys a second apart with nothing between: feet may pass through the
    // court, which is not what this is about.
    expect(validateAnimation(anim).filter((p) => !p.includes('above the ground'))).toEqual([]);
    const figure = anim.figures[1]!;
    expect(figure.racketHand).toBe('far');
    expect(anim.figures[0]!.racketHand).toBeUndefined();
    // Behind is the far hand's default; only the backhand's take-back is in front.
    expect(figure.keys.map((k) => k.racketFront)).toEqual([undefined, true, undefined, undefined]);
    expect(sampleAnimation(anim, 1.5).figures[1]!.racketFront).toBe(true);
    expect(sampleAnimation(anim, 2.5).figures[1]!.racketFront).toBe(false);
    // poseAt answers in the figure's hand, so the racket helpers can take it.
    // (The kit rounds a key's angles to 1e-4°.)
    close(sweetSpot(q.poseAt(2)), sweetSpot(forehandContact(6, far)), 5);
    expect(() => d.player({ racketHand: 'far' })).toThrow(/racketHand needs racket: true/);
  });

  it('a move changes the racket’s layer at its arrival, or from where layerAt says', () => {
    const layers = (layerAt?: number) => {
      const d = drill({ duration: 3, view: [-1, 3], surface: 'hard' });
      d.player({ racket: true })
        .at(0, serveTrophy(0))
        .move(1, serveDrop(0), { keys: 3, ...(layerAt === undefined ? {} : { layerAt }) })
        .loop({ keys: 1 });
      const anim = d.build();
      expect(validateAnimation(anim)).toEqual([]);
      return anim.figures[0]!.keys.map((k) => k.racketFront ?? true);
    };
    // Keys: the trophy at 0, in-betweens at 1/4, 2/4, 3/4 of the move, the drop, one more, the end.
    expect(layers()).toEqual([true, true, true, true, false, false, true]);
    expect(layers(0.5)).toEqual([true, true, false, false, false, false, true]);
    expect(layers(0)).toEqual([false, false, false, false, false, false, true]);
    expect(() => layers(1.5)).toThrow(/layerAt is 0 to 1/);
  });

  it('holds keep the layer and the loop’s last key carries none', () => {
    const d = drill({ duration: 3, view: [-1, 3], surface: 'hard' });
    const p = d.player({ racket: true }).at(0, serveDrop(0)).hold(1).at(2, serveTrophy(0)).loop();
    expect(p.keys.map((k) => k.racketFront)).toEqual([false, false, undefined, undefined]);
    expect('racketFront' in p.keys.at(-1)!).toBe(false);
  });

  it('writes the poster after the duration, and refuses one outside the loop', () => {
    const d = drill({ duration: 3, view: [-1, 3], surface: 'turf' });
    d.player().at(0, ready(0)).loop();
    expect(d.build().poster).toBeUndefined();
    expect(posterTime(d.build())).toBeCloseTo(1.2, 12);
    d.poster(1.23456);
    const anim = d.build();
    expect(Object.keys(anim).slice(0, 3)).toEqual(['format', 'duration', 'poster']);
    expect(anim.poster).toBe(1.2346);
    expect(validateAnimation(anim)).toEqual([]);
    expect(() => d.poster(3)).toThrow(/the poster at 3 s is not in \[0, 3\)/);
    expect(() => d.poster(-0.1)).toThrow(/not in/);
  });

  it('warns about a view too wide for the card: 9 m with one figure, 12 m with two', () => {
    const view = (width: number, figures: number) => {
      const d = drill({ duration: 3, view: [0, width], surface: 'hard' });
      d.player().at(0, ready(1)).loop();
      if (figures > 1)
        d.partner()
          .at(0, ready(2, { facing: -1 }))
          .loop();
      return framingWarning(d.build());
    };
    expect(view(6.5, 1)).toBeNull();
    expect(view(9, 1)).toBeNull();
    expect(view(9.5, 1)).toBe(
      'the view is 9.5 m wide; at most 9 m with one figure (6–8 m is better), or the figures are too small on the card: narrow it, compress the real distances, and say so in the header comment',
    );
    expect(view(12, 2)).toBeNull();
    expect(view(15.5, 2)).toMatch(/^the view is 15\.5 m wide; at most 12 m with two figures, /);
  });

  it('flies a ball on a true parabola for its time and rolls it to a stop', () => {
    const d = drill({ duration: 4, view: [-1, 6], surface: 'clay', slow: 2 });
    const b = d.ball('tennis');
    b.at(0, [0, 1]).fly(1, [4, 1]).roll(3, 1, { slowTo: 0 }).loop();
    const keys = d.build().balls[0]!.keys;
    // g / slow² = 2.4525 m/s², T = 1 s: arc = g·T²/8.
    expect(keys[0]!.arc).toBeCloseTo(9.81 / 4 / 8, 4);
    expect(keys[1]!.ease).toBe('out');
    expect(b.positionAt(0.5)[1]).toBeCloseTo(1 + 9.81 / 4 / 8, 4);
  });
});

describe('content rules (docs/drills.md, "Content file")', () => {
  const good = () => ({
    id: 'fb-wall-pass',
    partner: false,
    level: 'easy',
    minutes: 8,
    equipment: ['ball', 'wall'],
    bg: {
      title: 'Подавания в стена',
      goal: 'Подавай точно.',
      steps: ['Застани на 5 м.', 'Подай.', 'Спри топката.'],
      tips: [] as string[],
    },
    en: {
      title: 'Wall passes',
      goal: 'Pass accurately.',
      steps: ['Stand 5 m away.', 'Pass.', 'Stop the ball.'],
      tips: [] as string[],
    },
    sources: ['https://example.org/drill'],
    animation: fbWallPass,
  });

  it('a sound drill has no problems', () => {
    expect(drillProblems(good(), 'fb-')).toEqual([]);
  });

  it('names each broken rule as a sentence', () => {
    const d = good();
    d.id = 'tn-wall-pass';
    d.minutes = 31;
    d.bg.title = 'Подавания с вътрешната част на стъпалото';
    d.bg.steps = ['Само една стъпка.', 'Втора.', 'Трета.'];
    d.en.steps = ['One.', 'Two.'];
    d.en.goal = 'Pass. Then pass again.';
    d.bg.tips = ['Это не така.'];
    expect(drillProblems(d, 'fb-')).toEqual([
      'id must start fb-: tn-wall-pass',
      'minutes must be a whole number from 3 to 30: 31',
      'bg.title is 40 characters; at most 32',
      'en.goal is more than one sentence',
      'bg has a letter Bulgarian does not use: Э (in «Это не така.…»)',
      'bg has 3 steps and en 2; both languages need the same number',
      'animation: cues[2].step is 2, but the drill has 2 steps',
    ]);
  });
});

describe('the generated files', () => {
  it('formatJson round-trips and keeps a key on one line', () => {
    const value = rounded({
      a: [1, 2],
      keys: [{ t: 0, x: 0.1234567891 }],
      text: { goal: 'x'.repeat(60), steps: ['a', 'b'] },
    });
    const json = formatJson(value);
    expect(JSON.parse(json)).toEqual(value);
    expect(json).toContain('{ "t": 0, "x": 0.123457 }');
  });

  it('golden samples are taken at the ROUNDED k·d/8 and 0.37·d, the last k wrapping to 0', () => {
    const samples = goldenSamples(fbWallPass);
    expect(samples.map((s) => s.at)).toEqual(
      [...Array.from({ length: 9 }, (_, k) => (k * 4.9) / 8), 0.37 * 4.9].map((t) => rounded(t)),
    );
    for (const sample of samples)
      expect(sample.frame).toEqual(sampleAnimation(fbWallPass, sample.at));
    expect(samples[8]!.frame).toEqual(samples[0]!.frame);
  });

  it('a sample on a key shows what a port reading `at` from the file shows', () => {
    // 0.37 · 3 is 1.1099999999999999, a hair before the key at 1.11 that hides
    // the ball: sampled there, the fixture would say visible and a port that
    // samples the file's 1.11 would say hidden.
    const keys = [
      { t: 0, x: 0, y: 0.11 },
      { t: 1.11, x: 1, y: 0.11, hidden: true },
      { t: 3, x: 0, y: 0.11 },
    ];
    const anim = { ...fbWallPass, duration: 3, balls: [{ kind: 'football' as const, keys }] };
    const at111 = goldenSamples(anim).find((s) => s.at === 1.11)!;
    expect(at111.frame.balls[0]!.visible).toBe(false);
  });
});

describe('the sample drills', () => {
  it.each([
    ['fb-wall-pass', fbWallPass],
    ['tn-wall-forehand', tnWallForehand],
  ])('%s is valid playerz-figure/1 and its planted feet do not slide', (_, anim) => {
    expect(validateAnimation(anim)).toEqual([]);
    expect(footSkate(anim, 0.015)).toEqual([]);
    expect(framingWarning(anim)).toBeNull();
  });

  it('each has a poster at its contact', () => {
    // The pass: the ball still leaves the foot then; the forehand: the ball on the strings.
    expect(fbWallPass.poster).toBe(1);
    const frame = sampleAnimation(tnWallForehand, tnWallForehand.poster!);
    const ball = frame.balls[0]!;
    const head = frame.figures[0]!.joints.racket!.head;
    expect(Math.hypot(ball.x - head[0], ball.y - head[1])).toBeLessThan(1e-3);
  });

  it('the tennis ball bounces and meets the wall at its new radius', () => {
    const keys = tnWallForehand.balls[0]!.keys;
    // The bounce key sits on the court at the radius; the wall key touches the face.
    expect(keys.some((k) => k.y === 0.065)).toBe(true);
    const wall = tnWallForehand.props.find((p) => p.kind === 'wall')!;
    expect(keys.some((k) => Math.abs(k.x - (wall.x - 0.065)) < 1e-4)).toBe(true);
  });
});

/** Every number of `actual` within 1e-6 of `expected`, everything else equal; misses named. */
function within(actual: unknown, expected: unknown, where: string, misses: string[]) {
  if (typeof expected === 'number') {
    if (typeof actual !== 'number' || !(Math.abs(actual - expected) <= 1e-6))
      misses.push(`${where}: ${String(actual)}, expected ${expected}`);
  } else if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length !== expected.length)
      misses.push(`${where}: not a list of ${expected.length}`);
    else expected.forEach((e, i) => within(actual[i], e, `${where}[${i}]`, misses));
  } else if (expected !== null && typeof expected === 'object') {
    const a = (actual ?? {}) as Record<string, unknown>;
    const keys = new Set([...Object.keys(expected), ...Object.keys(a)]);
    for (const k of keys)
      within(a[k], (expected as Record<string, unknown>)[k], `${where}.${k}`, misses);
  } else if (actual !== expected)
    misses.push(`${where}: ${String(actual)}, expected ${String(expected)}`);
}

describe('the committed golden samples', () => {
  const dir = path.join(process.cwd(), 'scripts/drills/fixtures');
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.samples.json')) : [];

  type Fixture = {
    drills: Array<{
      animation: Animation;
      samples: Array<{ at: number; frame: { figures: Array<Record<string, unknown>> } }>;
    }>;
  };
  const read = (file: string) => JSON.parse(readFileSync(path.join(dir, file), 'utf8')) as Fixture;

  it('carry the racket’s layer in every frame of a racket figure', () => {
    // Some tennis drills hold no racket (the split step, the serve toss): only
    // figures that hold one carry the layer, and they must carry it everywhere.
    const racketFigures = read('TENNIS.samples.json').drills.flatMap((d) =>
      d.samples.flatMap((s) => s.frame.figures.filter((_, i) => d.animation.figures[i].racket)),
    );
    expect(racketFigures.length).toBeGreaterThan(0);
    for (const figure of racketFigures) expect(typeof figure.racketFront).toBe('boolean');
  });

  it('include the contract animation: both hands, both layers, a layer change on a sample time', () => {
    const [contract] = read('contract.samples.json').drills;
    expect(contract!.animation).toEqual(rounded(contractAnimation()));
    expect(contract!.animation.figures.map((f) => f.racketHand ?? 'near')).toEqual(['near', 'far']);
    const layers = (f: number) => contract!.samples.map((s) => s.frame.figures[f]!.racketFront);
    for (const f of [0, 1]) expect(new Set(layers(f))).toEqual(new Set([true, false]));
    // At 1 s the player's key turns the racket behind; at 1.48 s (0.37·d) the partner's ends its front.
    const at = (t: number) => contract!.samples.find((s) => s.at === t)!.frame.figures;
    expect(at(1)[0]!.racketFront).toBe(false);
    expect(at(1.48)[1]!.racketFront).toBe(false);
    expect(at(0.5)[1]!.racketFront).toBe(true);
  });

  it('match what motion.ts samples today (rebuild them after changing the runtime)', () => {
    for (const file of files) {
      const fixture = JSON.parse(readFileSync(path.join(dir, file), 'utf8')) as {
        drills: Array<{
          id: string;
          animation: Animation;
          samples: Array<{ at: number; frame: unknown }>;
        }>;
      };
      for (const d of fixture.drills) {
        expect(validateAnimation(d.animation)).toEqual([]);
        // What the iOS port checks: every number within 1e-6, the rest equal.
        const misses: string[] = [];
        for (const sample of d.samples) {
          within(
            sampleAnimation(d.animation, sample.at),
            sample.frame,
            `${d.id}@${sample.at}`,
            misses,
          );
        }
        expect(misses).toEqual([]);
      }
    }
  });
});
