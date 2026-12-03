/**
 * THE DRILL CONTENT BUILD: texts + animation scripts → what the app serves.
 *
 *   npx tsx scripts/drills/build.ts             release: every text has an animation and every
 *                                               animation a text; any problem writes nothing
 *   npx tsx scripts/drills/build.ts --partial   while drills are being made: only the drills that
 *                                               have both, a missing `bg` borrowed from `en` (loudly)
 *
 * Reads   scripts/drills/texts/<sport>.json      the content team's texts (never written here)
 *         scripts/drills/anim/<sport>/<id>.ts    one animation script per drill
 * Writes  src/content/drills/<SPORT>.json        the content file the server reads
 *         scripts/drills/fixtures/<SPORT>.samples.json
 *                                                golden samples the iOS port checks itself against
 *         scripts/drills/fixtures/contract.samples.json
 *                                                the same for content.ts `contractAnimation`, which
 *                                                exercises every rule whatever drills exist
 *
 * Options: --texts <dir> reads texts from elsewhere and --out <dir> writes both
 * outputs there instead (a dry run, or a test).
 *
 * Every drill is checked against docs/drills.md: the content rules (id,
 * level, minutes, equipment, both languages' lengths and shapes, Bulgarian
 * letters, sources) and validateAnimation, cues against the drill's steps.
 * The authoring-only fields (`skill`, the animation brief) are dropped: the
 * content file carries exactly the doc's shape.
 *
 * The fixtures hold, per drill, its animation (as the content file has it)
 * and sampleAnimation at t = k·duration/8 for k = 0…8 (8 is the wrap: it
 * must equal 0) and at 0.37·duration, each time rounded to 1e-6 before it is
 * sampled, every number rounded to 1e-6.
 *
 * Both outputs are written one value per line where it helps a reader and
 * one line per key or point where it does not, and are excluded from
 * Prettier (.prettierignore): they are generated; never edit them by hand.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { validateAnimation, type Animation } from '../../src/lib/drills/motion';

import {
  SPORTS,
  contentText,
  contractAnimation,
  drillProblems,
  formatJson,
  goldenSamples,
  isObject,
  rounded,
  type Drill,
  type Json,
} from './content';
import { DRILLS_DIR, TEXTS_DIR, animationFiles, loadAnimation, sportsOnDisk } from './files';

// ─── The build ──────────────────────────────────────────────────────────

const LOUD = '\u001b[1;33m'; // bold yellow
const RED = '\u001b[1;31m';
const RESET = '\u001b[0m';

async function main() {
  const { values } = parseArgs({
    options: {
      partial: { type: 'boolean', default: false },
      texts: { type: 'string' },
      out: { type: 'string' },
    },
  });
  const partial = values.partial;
  const textsDir = values.texts ? path.resolve(values.texts) : TEXTS_DIR;
  const root = path.resolve(DRILLS_DIR, '..', '..');
  const contentDir = values.out
    ? path.resolve(values.out)
    : path.join(root, 'src', 'content', 'drills');
  const fixturesDir = values.out ? path.resolve(values.out) : path.join(DRILLS_DIR, 'fixtures');

  const outputs: Array<{ file: string; body: string }> = [];
  let broken = 0;
  const problemsOf: string[] = [];

  for (const sport of sportsOnDisk(textsDir)) {
    const known = SPORTS[sport];
    if (!known) {
      problemsOf.push(`${sport}: no content key or id prefix for this sport in docs/drills.md`);
      continue;
    }
    const textsFile = path.join(textsDir, `${sport}.json`);
    let texts: Json[] = [];
    if (existsSync(textsFile)) {
      let raw: unknown;
      try {
        raw = JSON.parse(readFileSync(textsFile, 'utf8'));
      } catch {
        problemsOf.push(
          `${sport}: ${path.relative(root, textsFile)} is not valid JSON (mid-edit?)`,
        );
        continue;
      }
      const list = Array.isArray(raw)
        ? raw
        : isObject(raw) && Array.isArray(raw.drills)
          ? raw.drills
          : null;
      if (!list) {
        problemsOf.push(
          `${sport}: the texts file is neither a list of drills nor { "drills": [...] }`,
        );
        continue;
      }
      texts = list.filter(isObject);
    }
    const anims = animationFiles(sport);
    const byId = new Map(texts.map((t) => [t.id as string, t]));

    const missing: string[] = [];
    for (const t of texts)
      if (!anims.has(t.id as string)) missing.push(`${String(t.id)} has a text but no animation`);
    for (const id of anims.keys())
      if (!byId.has(id)) missing.push(`${id} has an animation but no text`);
    if (missing.length > 0) {
      if (partial) for (const m of missing) console.log(`  ${sport}: skipped, ${m}`);
      else problemsOf.push(...missing.map((m) => `${sport}: ${m}`));
    }

    const drills: Drill[] = [];
    const seen = new Set<string>();
    for (const t of texts) {
      const id = t.id as string;
      const file = anims.get(id);
      if (!file) continue;
      let animation: Animation;
      try {
        animation = await loadAnimation(file);
      } catch (err) {
        problemsOf.push(
          `${id}: the animation script fails: ${err instanceof Error ? err.message : String(err)}`,
        );
        broken++;
        continue;
      }
      let bg = t.bg;
      if (bg === undefined && partial && isObject(t.en)) {
        console.log(
          `${LOUD}  ${id}: NO BULGARIAN TEXT YET — bg is a copy of en; do not release this file${RESET}`,
        );
        bg = t.en;
      }
      // Checked exactly as it will be written: every number rounded to 1e-6.
      const drill = rounded({
        id,
        partner: t.partner,
        level: t.level,
        minutes: t.minutes,
        equipment: t.equipment,
        bg,
        en: t.en,
        sources: t.sources,
        animation,
      });
      const problems = drillProblems(drill, known.prefix);
      if (seen.has(id)) problems.push('id is not unique in the file');
      seen.add(id);
      if (problems.length > 0) {
        broken++;
        problemsOf.push(...problems.map((p) => `${id}: ${p}`));
        continue;
      }
      drills.push({
        ...drill,
        bg: contentText(drill.bg as Json),
        en: contentText(drill.en as Json),
      } as Drill);
    }

    if (drills.length === 0) {
      console.log(`  ${known.key}: no drill to write`);
      continue;
    }
    const content = { sport: known.key, drills: drills.map((d) => rounded(d)) };
    outputs.push({
      file: path.join(contentDir, `${known.key}.json`),
      body: `${formatJson(content)}\n`,
    });
    // Sampled from the animation exactly as the content file holds it.
    const fixtures = {
      format: 'playerz-figure/1',
      sport: known.key,
      note: 'Generated by scripts/drills/build.ts from src/lib/drills/motion.ts: for each drill, sampleAnimation(animation, at) at the rounded `at`. Numbers rounded to 1e-6; a port matches within 1e-6.',
      drills: content.drills.map((d) =>
        rounded({ id: d.id, animation: d.animation, samples: goldenSamples(d.animation) }),
      ),
    };
    outputs.push({
      file: path.join(fixturesDir, `${known.key}.samples.json`),
      body: `${formatJson(fixtures)}\n`,
    });
    console.log(`  ${known.key}: ${drills.length} drill(s): ${drills.map((d) => d.id).join(', ')}`);
  }

  // Not a drill: the rules a port gets wrong most easily, sampled whatever drills exist.
  const contract = rounded(contractAnimation());
  problemsOf.push(...validateAnimation(contract).map((p) => `contract: ${p}`));
  outputs.push({
    file: path.join(fixturesDir, 'contract.samples.json'),
    body: `${formatJson({
      format: 'playerz-figure/1',
      note: 'Generated by scripts/drills/build.ts from src/lib/drills/motion.ts: not a drill, but scripts/drills/content.ts contractAnimation(), which exercises a far-hand racket, racket layers that change on a sample time, a hidden ball and every easing. Read like the sport files.',
      drills: [rounded({ id: 'contract', animation: contract, samples: goldenSamples(contract) })],
    })}\n`,
  });

  if (problemsOf.length > 0) {
    console.log(`${RED}${problemsOf.length} problem(s):${RESET}`);
    for (const p of problemsOf) console.log(`  - ${p}`);
  }
  if (!partial && problemsOf.length > 0) {
    console.log(`${RED}Nothing written.${RESET}`);
    process.exit(1);
  }
  for (const { file, body } of outputs) {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, body);
    console.log(`wrote ${path.relative(process.cwd(), file)}`);
  }
  if (partial && broken > 0) {
    console.log(`${RED}${broken} drill(s) left out for the problems above.${RESET}`);
    process.exit(1);
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? (err.stack ?? err.message) : String(err));
  process.exit(1);
});
