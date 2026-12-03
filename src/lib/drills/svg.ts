import {
  BALL_RADIUS,
  COLORS,
  RACKET,
  RIG,
  STROKE,
  sampleAnimation,
  type Animation,
  type BallFrame,
  type FigureFrame,
  type Point,
  type Prop,
} from './motion';

/**
 * ONE FRAME OF A DRILL AS SVG: the reference look (docs/drills.md, "Drawing").
 *
 * The web draws drills with this, and the iPhone app's Canvas renderer copies
 * it shape for shape, so everything here is plain geometry that a second
 * renderer can reproduce from a sentence: round-capped lines, discs,
 * polygons, linear and radial gradients, group opacity. No filters, no
 * masks, no text, no clip paths beyond the frame itself.
 *
 * ═══ THE STAGE ═══
 *
 * World x maps onto the frame's width: s = width / (xMax − xMin) pixels a
 * metre, px = (x − xMin) · s. The ground line is at 80 % of the height and y
 * goes up from it: py = 0.8 · height − y · s. A 16:9 frame therefore shows y
 * from −0.2·H to 0.8·H, H = (xMax − xMin) · 9/16, as the doc says; another
 * aspect shows more or less sky and the same ground band.
 *
 * Every length is in metres and scales with the view, so a wider view draws a
 * smaller figure; only the ground line keeps at least one pixel.
 *
 * Painting order: the stage, the ground band and line, the props, every
 * shadow, the figures in order (far arm, far leg, the racket when it is
 * behind, torso, head, near leg, near arm, the racket when it is in front;
 * the far limbs as one layer at 50 %), the balls last, a tennis ball on its
 * halo.
 */

export interface FrameSvgOptions {
  /** The SVG's size in pixels. */
  width: number;
  height: number;
  /**
   * Prefix of the gradient ids. Two SVGs inlined in one page must not share
   * ids, so a page of several drills gives each its own; default `drill`.
   */
  id?: string;
}

/** The ground line's place, from the top, as a fraction of the height. */
export const GROUND_AT = 0.8;

/** Shape constants of the drawing, metres unless said otherwise. */
export const DRAWING = {
  groundLine: 0.025,
  /**
   * Every shadow's fill: a radial gradient of black at these opacities, at
   * the centre, halfway and at the rim.
   */
  shadowStops: [0.7, 0.42, 0],
  /** Figure shadow: half the feet's spread plus this, 0.06 tall, fading as the feet rise. */
  figureShadowPad: 0.16,
  figureShadowRy: 0.06,
  /** Its opacity: 1 − lowest sole height / this, at least `figureShadowMin`. */
  figureShadowFade: 1.2,
  figureShadowMin: 0.35,
  /**
   * Ball shadow, h the ball's height above resting: semi-axes
   * r · (ballShadowRx + ballShadowGrow · h) and r · ballShadowRy, opacity
   * 1 − h / ballShadowFade, at least `ballShadowMin`.
   */
  ballShadowRx: 1.2,
  ballShadowGrow: 0.25,
  ballShadowRy: 0.38,
  ballShadowFade: 2.5,
  ballShadowMin: 0.2,
  /**
   * The near arm's outline in the stage colour, each side: the arm is drawn
   * over the torso in the same gradient, and this gap is what separates them.
   */
  armOutline: 0.022,
  /** Racket: shaft and grip widths, the head's rim. */
  racketShaft: 0.032,
  racketGrip: 0.044,
  racketGripLength: 0.17,
  racketRim: 0.026,
  /**
   * The racket behind the torso (`racketFront` false) is one layer at this
   * opacity: dimmer, like the far limbs, but still a racket.
   */
  racketBehind: 0.6,
  /**
   * A tennis ball's halo, drawn just under it: a disc of `haloRadius` times
   * the ball's radius, filled with a radial gradient of the ball's colour
   * from `haloOpacity` at the centre to 0 at the rim. A football has none.
   */
  haloRadius: 2.2,
  haloOpacity: 0.25,
  /** Wall: body depth drawn behind the face, the face line, the courses. */
  wallDepth: 3,
  wallFace: 0.035,
  wallCourse: 0.3,
} as const;

const KAPPA = 0.5522847498; // a quarter circle as one cubic Bézier

/** A number for SVG: two decimals, no trailing zeros, never −0. */
function n(v: number): string {
  const r = Math.round(v * 100) / 100;
  return String(r === 0 ? 0 : r);
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** One frame of `anim` at time `t` (wrapping), as a complete SVG document. */
export function frameSvg(anim: Animation, t: number, options: FrameSvgOptions): string {
  const { width, height } = options;
  const id = options.id ?? 'drill';
  const [xMin, xMax] = anim.view;
  const s = width / (xMax - xMin);
  const groundY = height * GROUND_AT;
  const X = (x: number) => (x - xMin) * s;
  const Y = (y: number) => groundY - y * s;
  const w = (metres: number) => n(metres * s);
  const frame = sampleAnimation(anim, t);

  const defs: string[] = [];
  const body: string[] = [];

  // ── The stage ──
  const [top, bottom] = COLORS.surface[anim.surface];
  defs.push(
    `<linearGradient id="${id}-ground" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>`,
    `<radialGradient id="${id}-shade">${DRAWING.shadowStops.map((opacity, i) => `<stop offset="${n(i / 2)}" stop-color="${COLORS.shadow}" stop-opacity="${n(opacity)}"/>`).join('')}</radialGradient>`,
  );
  body.push(
    `<rect width="${n(width)}" height="${n(height)}" fill="${COLORS.stage}"/>`,
    `<rect x="0" y="${n(groundY)}" width="${n(width)}" height="${n(height - groundY)}" fill="url(#${id}-ground)"/>`,
    `<line x1="0" y1="${n(groundY)}" x2="${n(width)}" y2="${n(groundY)}" stroke="${COLORS.groundLine}" stroke-opacity="${COLORS.groundLineOpacity}" stroke-width="${n(Math.max(1, DRAWING.groundLine * s))}"/>`,
  );

  // ── Props ──
  for (const prop of anim.props) body.push(propSvg(prop, { X, Y, w, s, id }));

  // ── Shadows: figures, then visible balls ──
  for (const figure of frame.figures) {
    const j = figure.joints;
    const feet = [j.nearAnkle, j.nearToe, j.nearHeel, j.farAnkle, j.farToe, j.farHeel];
    const lo = Math.min(...feet.map((p) => p[0]));
    const hi = Math.max(...feet.map((p) => p[0]));
    const lift = Math.max(0, Math.min(...feet.map((p) => p[1])) - RIG.sole);
    const fade = clamp(1 - lift / DRAWING.figureShadowFade, DRAWING.figureShadowMin, 1);
    body.push(
      `<ellipse cx="${n(X((lo + hi) / 2))}" cy="${n(groundY)}" rx="${w((hi - lo) / 2 + DRAWING.figureShadowPad)}" ry="${w(DRAWING.figureShadowRy)}" fill="url(#${id}-shade)" opacity="${n(fade)}"/>`,
    );
  }
  for (const ball of frame.balls) {
    if (!ball.visible) continue;
    const r = BALL_RADIUS[ball.kind];
    const lift = Math.max(0, ball.y - r);
    const fade = clamp(1 - lift / DRAWING.ballShadowFade, DRAWING.ballShadowMin, 1);
    const rx = r * (DRAWING.ballShadowRx + DRAWING.ballShadowGrow * lift);
    body.push(
      `<ellipse cx="${n(X(ball.x))}" cy="${n(groundY)}" rx="${w(rx)}" ry="${w(r * DRAWING.ballShadowRy)}" fill="url(#${id}-shade)" opacity="${n(fade)}"/>`,
    );
  }

  // ── Figures ──
  frame.figures.forEach((figure, i) => {
    const gradient = `${id}-figure${i}`;
    const j = figure.joints;
    const crown = j.head[1] + RIG.headRadius;
    const sole =
      Math.min(
        j.nearAnkle[1],
        j.nearToe[1],
        j.nearHeel[1],
        j.farAnkle[1],
        j.farToe[1],
        j.farHeel[1],
      ) - RIG.sole;
    const [from, to] = figure.role === 'partner' ? COLORS.partner : COLORS.player;
    defs.push(
      `<linearGradient id="${gradient}" gradientUnits="userSpaceOnUse" x1="0" y1="${n(Y(crown))}" x2="0" y2="${n(Y(sole))}"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>`,
    );
    body.push(figureSvg(figure, `url(#${gradient})`, { w, X, Y, s }));
  });

  // ── Balls, on top; a tennis ball on its halo ──
  if (frame.balls.some((ball) => ball.visible && ball.kind === 'tennis')) {
    defs.push(
      `<radialGradient id="${id}-halo"><stop offset="0" stop-color="${COLORS.tennis}" stop-opacity="${n(DRAWING.haloOpacity)}"/><stop offset="1" stop-color="${COLORS.tennis}" stop-opacity="0"/></radialGradient>`,
    );
  }
  for (const ball of frame.balls) {
    if (!ball.visible) continue;
    if (ball.kind === 'tennis') {
      body.push(
        `<circle cx="${n(X(ball.x))}" cy="${n(Y(ball.y))}" r="${w(DRAWING.haloRadius * BALL_RADIUS.tennis)}" fill="url(#${id}-halo)"/>`,
      );
    }
    body.push(ballSvg(ball, { X, Y, w, s }));
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n(width)}" height="${n(height)}" viewBox="0 0 ${n(width)} ${n(height)}">` +
    `<defs>${defs.join('')}</defs>${body.join('')}</svg>`
  );
}

interface Pen {
  X: (x: number) => number;
  Y: (y: number) => number;
  w: (metres: number) => string;
  s: number;
}

/**
 * A figure: far arm and far leg as one layer at 50 % (so their own overlaps do
 * not darken), the racket here when it is behind (one layer at
 * `DRAWING.racketBehind`), then torso, head, near leg, the near arm's outline
 * in the stage colour, the near arm, and the racket here when it is in front.
 * Bones are round-capped lines; the head and hands are discs; all in `paint`.
 */
function figureSvg(figure: FigureFrame, paint: string, pen: Pen): string {
  const j = figure.joints;
  const { X, Y, w } = pen;
  const bone = (a: Point, b: Point, width: number) =>
    `<line x1="${n(X(a[0]))}" y1="${n(Y(a[1]))}" x2="${n(X(b[0]))}" y2="${n(Y(b[1]))}" stroke-width="${w(width)}"/>`;
  const disc = (c: Point, r: number, fill: string) =>
    `<circle cx="${n(X(c[0]))}" cy="${n(Y(c[1]))}" r="${w(r)}" fill="${fill}" stroke="none"/>`;
  const far =
    bone(j.shoulder, j.farElbow, STROKE.upperArm) +
    bone(j.farElbow, j.farWrist, STROKE.forearm) +
    disc(j.farHand, RIG.handRadius, paint) +
    bone(j.pelvis, j.farKnee, STROKE.thigh) +
    bone(j.farKnee, j.farAnkle, STROKE.shin) +
    bone(j.farHeel, j.farToe, STROKE.foot);
  const near =
    bone(j.pelvis, j.neck, STROKE.torso) +
    disc(j.head, RIG.headRadius, paint) +
    bone(j.pelvis, j.nearKnee, STROKE.thigh) +
    bone(j.nearKnee, j.nearAnkle, STROKE.shin) +
    bone(j.nearHeel, j.nearToe, STROKE.foot);
  const o = DRAWING.armOutline;
  const outline =
    `<g stroke="${COLORS.stage}">` +
    bone(j.shoulder, j.nearElbow, STROKE.upperArm + 2 * o) +
    bone(j.nearElbow, j.nearWrist, STROKE.forearm + 2 * o) +
    disc(j.nearHand, RIG.handRadius + o, COLORS.stage) +
    `</g>`;
  const arm =
    bone(j.shoulder, j.nearElbow, STROKE.upperArm) +
    bone(j.nearElbow, j.nearWrist, STROKE.forearm) +
    disc(j.nearHand, RIG.handRadius, paint);
  const held = j.racket !== undefined && figure.key.racket !== undefined;
  // A frame without the layer (a figure without a racket) draws none anyway.
  const front = figure.racketFront !== false;
  return (
    `<g fill="none" stroke="${paint}" stroke-linecap="round">` +
    `<g opacity="0.5">${far}</g>` +
    (held && !front ? racketSvg(figure, pen, DRAWING.racketBehind) : '') +
    `${near}${outline}${arm}</g>` +
    (held && front ? racketSvg(figure, pen, 1) : '')
  );
}

/**
 * The racket: a dark grip from the butt, a light shaft to the throat, and the
 * head, an ellipse 0.16 along the axis and 0.12 across, rimmed, its strings a
 * light wash. Mid-turn the facing squeezes the head like every other point,
 * so it is drawn as the unit circle mapped by the affine map
 * centre + u · 0.16·axis + v · 0.12·across, four cubic Béziers. One group at
 * `opacity`: 1 in front, `DRAWING.racketBehind` behind the torso.
 */
function racketSvg(figure: FigureFrame, pen: Pen, opacity: number): string {
  const r = figure.joints.racket!;
  const { X, Y, w } = pen;
  const theta = (figure.key.racket! * Math.PI) / 180;
  const across: Point = [figure.facing * Math.cos(theta), Math.sin(theta)];
  const map = (u: number, v: number): string => {
    const x = r.head[0] + u * RACKET.headAlong * r.axis[0] + v * RACKET.headAcross * across[0];
    const y = r.head[1] + u * RACKET.headAlong * r.axis[1] + v * RACKET.headAcross * across[1];
    return `${n(X(x))} ${n(Y(y))}`;
  };
  const k = KAPPA;
  const head =
    `M${map(1, 0)}C${map(1, k)} ${map(k, 1)} ${map(0, 1)}C${map(-k, 1)} ${map(-1, k)} ${map(-1, 0)}` +
    `C${map(-1, -k)} ${map(-k, -1)} ${map(0, -1)}C${map(k, -1)} ${map(1, -k)} ${map(1, 0)}Z`;
  const gripEnd: Point = [
    r.butt[0] + DRAWING.racketGripLength * r.axis[0],
    r.butt[1] + DRAWING.racketGripLength * r.axis[1],
  ];
  const line = (a: Point, b: Point, color: string, width: number) =>
    `<line x1="${n(X(a[0]))}" y1="${n(Y(a[1]))}" x2="${n(X(b[0]))}" y2="${n(Y(b[1]))}" stroke="${color}" stroke-width="${w(width)}" stroke-linecap="round"/>`;
  return (
    (opacity < 1 ? `<g opacity="${n(opacity)}">` : `<g>`) +
    line(r.butt, r.throat, COLORS.racketFrame, DRAWING.racketShaft) +
    line(r.butt, gripEnd, COLORS.racketGrip, DRAWING.racketGrip) +
    `<path d="${head}" fill="${COLORS.racketFrame}" fill-opacity="${COLORS.racketStringsOpacity}" stroke="${COLORS.racketFrame}" stroke-width="${w(DRAWING.racketRim)}"/>` +
    `</g>`
  );
}

/**
 * A ball, turned by `rot`. SVG's y points down, so a world turn of `rot`
 * radians is `rotate(−rot in degrees)`. A football is white with a dark
 * pentagon and five seams to the rim; a tennis ball is optic yellow with two
 * facing seam curves.
 */
function ballSvg(ball: BallFrame, pen: Pen): string {
  const { X, Y, s } = pen;
  const r = BALL_RADIUS[ball.kind] * s;
  const turn = n((-ball.rot * 180) / Math.PI);
  const open = `<g transform="translate(${n(X(ball.x))} ${n(Y(ball.y))}) rotate(${turn})">`;
  if (ball.kind === 'tennis') {
    const seam = (side: 1 | -1) =>
      `M${n(side * 0.74 * r)} ${n(-0.62 * r)}C${n(side * 0.22 * r)} ${n(-0.22 * r)} ${n(side * 0.22 * r)} ${n(0.22 * r)} ${n(side * 0.74 * r)} ${n(0.62 * r)}`;
    return (
      open +
      `<circle r="${n(r)}" fill="${COLORS.tennis}"/>` +
      `<path d="${seam(1)}${seam(-1)}" fill="none" stroke="${COLORS.tennisSeam}" stroke-width="${n(0.16 * r)}" stroke-linecap="round"/>` +
      `</g>`
    );
  }
  const pentagon: string[] = [];
  const seams: string[] = [];
  for (let k = 0; k < 5; k++) {
    const a = -Math.PI / 2 + (k * 2 * Math.PI) / 5;
    const c = Math.cos(a);
    const d = Math.sin(a);
    pentagon.push(`${n(0.36 * r * c)},${n(0.36 * r * d)}`);
    seams.push(`M${n(0.36 * r * c)} ${n(0.36 * r * d)}L${n(0.9 * r * c)} ${n(0.9 * r * d)}`);
  }
  return (
    open +
    `<circle r="${n(r)}" fill="${COLORS.football}" stroke="${COLORS.footballPatch}" stroke-width="${n(0.09 * r)}"/>` +
    `<path d="${seams.join('')}" stroke="${COLORS.footballPatch}" stroke-width="${n(0.1 * r)}" stroke-linecap="round"/>` +
    `<polygon points="${pentagon.join(' ')}" fill="${COLORS.footballPatch}"/>` +
    `</g>`
  );
}

/** A static prop, standing on the ground line. */
function propSvg(prop: Prop, pen: Pen & { id: string }): string {
  const { X, Y, w } = pen;
  const pt = (x: number, y: number) => `${n(X(x))},${n(Y(y))}`;
  const line = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: string,
    width: number,
    extra = '',
  ) =>
    `<line x1="${n(X(x1))}" y1="${n(Y(y1))}" x2="${n(X(x2))}" y2="${n(Y(y2))}" stroke="${color}" stroke-width="${w(width)}" stroke-linecap="round"${extra}/>`;
  const x = prop.x;
  switch (prop.kind) {
    case 'cone':
      // 0.23 tall, a light band at half height, on a square base.
      return (
        `<polygon points="${pt(x - 0.1, 0)} ${pt(x - 0.03, 0.23)} ${pt(x + 0.03, 0.23)} ${pt(x + 0.1, 0)}" fill="${COLORS.cone}"/>` +
        `<polygon points="${pt(x - 0.066, 0.11)} ${pt(x - 0.053, 0.15)} ${pt(x + 0.053, 0.15)} ${pt(x + 0.066, 0.11)}" fill="${COLORS.white}" fill-opacity="0.75"/>` +
        line(x - 0.14, 0.01, x + 0.14, 0.01, COLORS.cone, 0.02)
      );
    case 'disc':
      // A flat dome marker, 0.2 across and 0.05 high.
      return `<path d="M${pt(x - 0.1, 0)}Q${pt(x, 0.1)} ${pt(x + 0.1, 0)}Z" fill="${COLORS.marker}"/>`;
    case 'wall': {
      // The face at x, the body behind it on `side`, courses every 0.3.
      const h = prop.height ?? 2.4;
      const dir = prop.side === 'left' ? -1 : 1;
      const back = x + dir * DRAWING.wallDepth;
      const courses: string[] = [];
      for (let y = DRAWING.wallCourse; y < h - 0.05; y += DRAWING.wallCourse) {
        courses.push(line(x, y, back, y, COLORS.white, 0.014, ' stroke-opacity="0.07"'));
      }
      return (
        `<polygon points="${pt(x, 0)} ${pt(x, h)} ${pt(back, h)} ${pt(back, 0)}" fill="${COLORS.wall}"/>` +
        courses.join('') +
        line(x, h, back, h, COLORS.wallFace, DRAWING.wallFace) +
        line(x, 0, x, h, COLORS.wallFace, DRAWING.wallFace)
      );
    }
    case 'goal': {
      // The near post, 2.44 high; the net slopes 1.6 back to the ground.
      const dir = prop.side === 'left' ? -1 : 1;
      const back = x + dir * 1.6;
      const mesh: string[] = [];
      for (let k = 1; k < 8; k++) {
        const mx = x + (dir * 1.6 * k) / 8;
        mesh.push(
          line(mx, 0, mx, 2.44 * (1 - k / 8), COLORS.white, 0.012, ' stroke-opacity="0.18"'),
        );
      }
      return (
        `<polygon points="${pt(x, 0)} ${pt(x, 2.44)} ${pt(back, 0)}" fill="${COLORS.white}" fill-opacity="0.06"/>` +
        mesh.join('') +
        line(x, 2.44, back, 0, COLORS.white, 0.02, ' stroke-opacity="0.4"') +
        line(x, 0, x, 2.44, COLORS.white, 0.1) +
        `<circle cx="${n(X(x))}" cy="${n(Y(2.44))}" r="${w(0.07)}" fill="${COLORS.white}"/>`
      );
    }
    case 'net':
      // Seen along the court: a post 0.914 high with the white tape on top.
      return (
        line(x, 0, x, 0.88, COLORS.netBody, 0.04) + line(x, 0.86, x, 0.914, COLORS.white, 0.06)
      );
    case 'line': {
      // A court line, a bright strip just under the ground line.
      const lo = Math.min(x, prop.x2);
      const hi = Math.max(x, prop.x2);
      return `<rect x="${n(X(lo))}" y="${n(Y(0))}" width="${w(hi - lo)}" height="${w(0.05)}" fill="${COLORS.white}" fill-opacity="0.8"/>`;
    }
    case 'target':
      // A ring on the ground, seen almost edge-on.
      return `<ellipse cx="${n(X(x))}" cy="${n(Y(0.01))}" rx="${w(0.35)}" ry="${w(0.06)}" fill="${COLORS.target}" fill-opacity="0.22" stroke="${COLORS.target}" stroke-width="${w(0.035)}"/>`;
    case 'ladder': {
      // Rails along the ground, a rung every 0.45.
      const lo = Math.min(x, prop.x2);
      const hi = Math.max(x, prop.x2);
      const rungs: string[] = [];
      for (let rx = lo; rx <= hi + 1e-9; rx += 0.45) {
        rungs.push(
          `<rect x="${n(X(rx - 0.02))}" y="${n(Y(0.03))}" width="${w(0.04)}" height="${w(0.03)}" fill="${COLORS.marker}"/>`,
        );
      }
      return (
        line(lo, 0.012, hi, 0.012, COLORS.marker, 0.018, ' stroke-opacity="0.7"') + rungs.join('')
      );
    }
    case 'hurdle':
      // A mini hurdle from the side: one upright 0.2 high on a foot, the bar end-on.
      return (
        line(x - 0.09, 0.012, x + 0.09, 0.012, COLORS.marker, 0.024) +
        line(x, 0, x, 0.2, COLORS.marker, 0.03) +
        `<circle cx="${n(X(x))}" cy="${n(Y(0.2))}" r="${w(0.03)}" fill="${COLORS.marker}"/>`
      );
    case 'basket': {
      // A wire basket on two legs, tennis balls on top.
      const balls: string[] = [];
      for (const [bx, by] of [
        [-0.12, 0.8],
        [-0.04, 0.81],
        [0.04, 0.8],
        [0.12, 0.81],
        [-0.08, 0.87],
        [0.08, 0.87],
      ] as const) {
        balls.push(
          `<circle cx="${n(X(x + bx))}" cy="${n(Y(by))}" r="${w(0.05)}" fill="${COLORS.tennis}"/>`,
        );
      }
      return (
        line(x - 0.17, 0, x - 0.13, 0.42, COLORS.basket, 0.025) +
        line(x + 0.17, 0, x + 0.13, 0.42, COLORS.basket, 0.025) +
        balls.join('') +
        `<rect x="${n(X(x - 0.19))}" y="${n(Y(0.8))}" width="${w(0.38)}" height="${w(0.38)}" fill="${COLORS.white}" fill-opacity="0.08" stroke="${COLORS.basket}" stroke-width="${w(0.025)}"/>`
      );
    }
  }
}
