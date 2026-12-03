/**
 * CONTACT SHEETS FOR DRILL ANIMATIONS: look at every frame before it ships.
 *
 *   npx tsx scripts/drills/sheet.ts fb-wall-pass                      12 frames over the loop
 *   npx tsx scripts/drills/sheet.ts fb-wall-pass --frames 24
 *   npx tsx scripts/drills/sheet.ts fb-wall-pass --from 1.0 --to 1.4  a phase, closely
 *   npx tsx scripts/drills/sheet.ts fb-wall-pass --at 1.15            one frame at 3x: a contact
 *   npx tsx scripts/drills/sheet.ts fb-wall-pass --at 1.15 --view 0,3 the same, zoomed on x 0–3 m
 *   npx tsx scripts/drills/sheet.ts fb-wall-pass --speeds             also how fast pelvis, hands, feet, ball move
 *   npx tsx scripts/drills/sheet.ts --poses                           the pose library
 *
 * Options: --size sheet|card (390×219 or 340×191 frames, default sheet),
 * --scale n (for --at, default 3), --view=xMin,xMax[,yMin] (draw another part
 * of the world; the frame stays 16:9; yMin raises the window off the ground,
 * for a contact high up: --view=-0.5,2,1.2 shows y from 1.2 to 2.6).
 *
 * Renders with src/lib/drills/svg.ts, the reference look, and rsvg-convert
 * (brew install librsvg). Writes scripts/drills/out/<id>.png (<id>-card.png
 * at card size, <id>-<from>-<to>.png for a range, <id>@<t>.png for --at),
 * and prints the validator's problems, the ball report, sliding feet,
 * impossible joints (`!`, fix them) and arms worth a look (`?`, judge them),
 * so one command shows what is wrong and what it looks like.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { validateAnimation, type Animation } from '../../src/lib/drills/motion';
import { frameSvg } from '../../src/lib/drills/svg';

import { DRILLS_DIR, animationFile, loadAnimation } from './files';
import { armNotes, jointProblems } from './ik';
import { ballReport, footSkate, jointReport, speedReport } from './kit';
import { catalogue } from './poses';

const OUT = path.join(DRILLS_DIR, 'out');
const RSVG = existsSync('/opt/homebrew/bin/rsvg-convert')
  ? '/opt/homebrew/bin/rsvg-convert'
  : 'rsvg-convert';

const SIZES = { sheet: [390, 219], card: [340, 191] } as const;
const PAPER = '#0B0A10';
const INK = '#C9C5D6';
const FONT = 'font-family="Helvetica, Arial, sans-serif"';

function die(message: string): never {
  console.error(message);
  process.exit(1);
}

const label = (x: number, y: number, text: string, size = 13, color = INK) =>
  `<text x="${x}" y="${y}" fill="${color}" font-size="${size}" ${FONT}>${text}</text>`;

/** One frame placed in a sheet: the frame's own SVG nested at (x, y). */
const nest = (svg: string, x: number, y: number) => svg.replace('<svg ', `<svg x="${x}" y="${y}" `);

function png(svg: string, file: string) {
  mkdirSync(path.dirname(file), { recursive: true });
  execFileSync(RSVG, ['-f', 'png', '-o', file], { input: svg });
  console.log(`wrote ${path.relative(process.cwd(), file)}`);
}

function columnsFor(n: number): number {
  if (n <= 4) return n;
  if (n <= 12) return 4;
  if (n <= 24) return 6;
  return 8;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      frames: { type: 'string', default: '12' },
      from: { type: 'string' },
      to: { type: 'string' },
      at: { type: 'string' },
      size: { type: 'string', default: 'sheet' },
      scale: { type: 'string', default: '3' },
      view: { type: 'string' },
      poses: { type: 'boolean', default: false },
      speeds: { type: 'boolean', default: false },
    },
  });

  if (values.poses) return poseSheet(positionals[0]);

  const id = positionals[0];
  if (!id)
    die('Usage: npx tsx scripts/drills/sheet.ts <drill-id> [--frames 12] [--at <s>] | --poses');
  const file = animationFile(id);
  if (!file) die(`No animation for ${id}: expected scripts/drills/anim/<sport>/${id}.ts`);
  const anim = await loadAnimation(file);

  const problems = validateAnimation(anim);
  if (problems.length === 0) console.log(`${id}: valid playerz-figure/1, ${anim.duration} s`);
  else {
    console.log(`${id}: ${problems.length} problem(s)`);
    for (const p of problems) console.log(`  - ${p}`);
  }
  for (const line of ballReport(anim)) console.log(line);
  for (const line of footSkate(anim)) console.log(`  ! ${line}`);
  const joints = jointReport(anim);
  for (const line of joints.problems) console.log(`  ! ${line}`);
  for (const line of joints.notes) console.log(`  ? ${line}`);
  if (values.speeds) {
    console.log(`speeds, ${anim.duration} s, a bar every 0.05 s (· hidden):`);
    for (const line of speedReport(anim)) console.log(line);
  }

  const size = SIZES[values.size as keyof typeof SIZES];
  if (!size) die('--size is sheet or card');
  const window = values.view ? parseView(values.view) : null;
  const shown: Animation = window ? { ...anim, view: window.view } : anim;
  /** One frame at w×h pixels, through the --view window when one is given. */
  const draw = (t: number, w: number, h: number, id: string) =>
    window?.yMin === undefined
      ? frameSvg(shown, t, { width: w, height: h, id })
      : raised(shown, t, w, h, id, window.yMin);

  if (values.at !== undefined) {
    const t = Number(values.at);
    if (!Number.isFinite(t)) die('--at takes seconds');
    const scale = Number(values.scale);
    const [w, h] = [size[0] * scale, size[1] * scale];
    const head = 30;
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h + head}">` +
      `<rect width="100%" height="100%" fill="${PAPER}"/>` +
      label(
        10,
        21,
        `${id}  t = ${t.toFixed(3)} s${values.view ? `  view ${values.view}` : ''}`,
        16,
      ) +
      nest(draw(t, w, h, 'at'), 0, head) +
      `</svg>`;
    return png(svg, path.join(OUT, `${id}@${t.toFixed(2)}.png`));
  }

  const n = Number(values.frames);
  if (!Number.isInteger(n) || n < 1 || n > 64) die('--frames is 1 to 64');
  const from = values.from !== undefined ? Number(values.from) : 0;
  const ranged = values.from !== undefined || values.to !== undefined;
  const to = values.to !== undefined ? Number(values.to) : anim.duration;
  // Over the whole loop the last frame would repeat the first, so step d/n;
  // over a range, include both ends.
  const times = Array.from({ length: n }, (_, k) =>
    ranged ? from + ((to - from) * k) / Math.max(1, n - 1) : (anim.duration * k) / n,
  );
  const cols = columnsFor(n);
  const rows = Math.ceil(n / cols);
  const [fw, fh] = size;
  const band = 22;
  const top = 34;
  const gap = 6;
  const width = cols * fw + (cols + 1) * gap;
  const height = top + rows * (fh + band + gap) + gap;
  const cells = times.map((t, k) => {
    const x = gap + (k % cols) * (fw + gap);
    const y = top + Math.floor(k / cols) * (fh + band + gap);
    return (
      label(x + 4, y + 16, `${k + 1}.  t = ${t.toFixed(2)} s`) +
      nest(draw(t, fw, fh, `f${k}`), x, y + band)
    );
  });
  const title = `${id} — ${anim.duration} s loop, ${n} frames${ranged ? ` from ${from} to ${to} s` : ''}${problems.length ? `, ${problems.length} problem(s)` : ', valid'}`;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
    `<rect width="100%" height="100%" fill="${PAPER}"/>` +
    label(gap + 4, 23, title, 16, '#FFFFFF') +
    cells.join('') +
    `</svg>`;
  const suffix = `${ranged ? `-${from}-${to}` : ''}${values.size === 'card' ? '-card' : ''}`;
  png(svg, path.join(OUT, `${id}${suffix}.png`));
}

function parseView(text: string): { view: [number, number]; yMin?: number } {
  const [a, b, c] = text.split(',').map(Number);
  if (!Number.isFinite(a) || !Number.isFinite(b) || !(b! > a!)) die('--view is xMin,xMax[,yMin]');
  if (c !== undefined && !Number.isFinite(c)) die('--view is xMin,xMax[,yMin]');
  return { view: [a!, b!], ...(c !== undefined ? { yMin: c } : {}) };
}

/**
 * A frame whose window starts `yMin` metres up instead of the stage's own
 * 16:9 framing: the frame is drawn taller (more sky, the same scale) and
 * cropped to w×h, so a serve's contact or a header can be looked at closely.
 */
function raised(anim: Animation, t: number, w: number, h: number, id: string, yMin: number) {
  const s = w / (anim.view[1] - anim.view[0]);
  const top = yMin + h / s;
  // Tall enough that y = top is inside the frame (the ground is at 80 % of
  // its height) and y = yMin above its bottom.
  const tall = Math.max(h, (top * s) / 0.8, (-yMin * s) / 0.2);
  const crop = 0.8 * tall - top * s;
  return frameSvg(anim, t, { width: w, height: tall, id }).replace(
    /^<svg ([^>]*)width="[^"]*" height="[^"]*" viewBox="[^"]*"/,
    `<svg $1width="${w}" height="${h}" viewBox="0 ${crop.toFixed(2)} ${w} ${h}"`,
  );
}

/**
 * Every pose of the library in a grid, each with its ball where it touches
 * one; a filter keeps the poses whose names contain it, drawn larger.
 */
function poseSheet(filter?: string) {
  const entries = catalogue().filter(
    (e) => !filter || e.name.toLowerCase().includes(filter.toLowerCase()),
  );
  if (entries.length === 0) die(`No pose matches ${filter}`);
  const cols = filter ? Math.min(4, entries.length) : 8;
  const fw = filter ? 330 : 220;
  const fh = filter ? 390 : 260;
  const band = 22;
  const gap = 6;
  const rows = Math.ceil(entries.length / cols);
  const cells = entries.map((e, k) => {
    const x = gap + (k % cols) * (fw + gap);
    const y = gap + Math.floor(k / cols) * (fh + band + gap);
    const key = { t: 0, ...e.pose };
    const anim: Animation = {
      format: 'playerz-figure/1',
      duration: 3,
      view: [-1.45, 1.6],
      surface: e.racket ? 'hard' : 'grass',
      props: [],
      figures: [{ role: 'player', racket: e.racket, keys: [key, { ...key, t: 3 }] }],
      balls: e.ball
        ? [
            {
              kind: e.ball.kind,
              keys: [
                { t: 0, x: e.ball.at[0], y: e.ball.at[1] },
                { t: 3, x: e.ball.at[0], y: e.ball.at[1] },
              ],
            },
          ]
        : [],
    };
    const problems = [
      ...validateAnimation(anim).filter((p) => !p.startsWith('"view"')),
      ...jointProblems(e.pose),
    ];
    const mark = problems.length ? ' ⚠' : '';
    for (const p of problems) console.log(`${e.name}: ! ${p}`);
    for (const p of armNotes(e.pose)) console.log(`${e.name}: ? ${p}`);
    return (
      label(x + 4, y + 16, `${e.name}${mark}`) +
      nest(frameSvg(anim, 0, { width: fw, height: fh, id: `p${k}` }), x, y + band)
    );
  });
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${cols * (fw + gap) + gap}" height="${rows * (fh + band + gap) + gap}">` +
    `<rect width="100%" height="100%" fill="${PAPER}"/>` +
    cells.join('') +
    `</svg>`;
  png(svg, path.join(OUT, filter ? `poses-${filter}.png` : 'poses.png'));
}

main().catch((err: unknown) =>
  die(err instanceof Error ? (err.stack ?? err.message) : String(err)),
);
