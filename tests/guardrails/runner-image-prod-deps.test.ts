import { globSync, readFileSync } from 'node:fs';

/**
 * THE PRODUCTION IMAGE CARRIES PRODUCTION DEPENDENCIES ONLY (#781).
 *
 * The runner stage used to copy the builder's whole node_modules, so jest,
 * jsdom and every other devDependency shipped to production. Nothing there
 * loaded them, but Trivy's IMAGE scan cannot know that: on 2026-12-22 parse5
 * (through jest-environment-jsdom) failed every PR, and a `.trivyignore` entry
 * was the only thing holding CI open.
 *
 * The Dockerfile now prunes `deps` into a `prod-deps` stage and the runner
 * copies from there. Each rule below is one way that quietly comes undone:
 *
 *   - a runner COPY of node_modules from `builder` or `deps` brings every
 *     devDependency back, and the image still starts, so nothing else notices;
 *   - a prune in `builder` itself would take tsx from playerz-migrator, the
 *     `--target builder` image every runbook runs its scripts in;
 *   - a runbook line that runs `npx`, `npm` or `tsx` in the RUNTIME image
 *     fails at 03:00: it has no npm, no npx and no devDependencies. Nor does
 *     `node scripts/...`: node and the production packages are there, but
 *     scripts/ is never copied into the runner. Those belong in
 *     playerz-migrator. A plain `node -e "..."` against the production
 *     packages works there, so it passes.
 */

const DOCKERFILE = readFileSync('Dockerfile', 'utf8');

/** The Dockerfile's stages, by name: each `FROM … AS name` up to the next. */
function stages(src: string): Map<string, string> {
  const out = new Map<string, string>();
  const parts = src.split(/^(?=FROM )/m).filter((p) => p.startsWith('FROM '));
  for (const part of parts) {
    const name = /^FROM \S+ AS (\S+)/.exec(part)?.[1];
    if (name) out.set(name, part);
  }
  return out;
}

/** The stages a stage copies node_modules from, in order. */
function nodeModulesSources(stage: string): string[] {
  return [...stage.matchAll(/^COPY --from=(\S+)[^\n]*\/app\/node_modules\b[^\n]*$/gm)].map(
    (m) => m[1],
  );
}

/**
 * A command run in the runtime image, by tag (`docker run … playerz:local npx …`)
 * or in its container (`docker exec playerz-app npx …`), that cannot work
 * there: npx, npm or tsx, or node running a file from scripts/.
 */
const RUNS_IN_RUNTIME_IMAGE =
  /\b(?:playerz:[\w.-]+|playerz(?:-staging)?-app)\s+(?:(?:npx|npm|tsx)\b|node\b[^\n]*?\bscripts\/)/;

/**
 * A file's commands one per line, a backslash-continued command joined into
 * one, so `playerz:local \` above `npx tsx …` is read as the one command it
 * is. Each keeps the line number it starts on.
 */
function logicalLines(src: string): { line: string; n: number }[] {
  const out: { line: string; n: number }[] = [];
  let pending: { line: string; n: number } | null = null;
  for (const [i, raw] of src.split('\n').entries()) {
    const text = raw.trim();
    const continues = text.endsWith('\\');
    const part = continues ? text.slice(0, -1).trimEnd() : text;
    pending = pending
      ? { line: `${pending.line} ${part}`, n: pending.n }
      : { line: part, n: i + 1 };
    if (!continues) {
      out.push(pending);
      pending = null;
    }
  }
  if (pending) out.push(pending);
  return out;
}

describe('the runner image carries production dependencies only', () => {
  const byName = stages(DOCKERFILE);

  it('the scan found the stages', () => {
    // Without this, a renamed stage makes every assertion below vacuous.
    expect([...byName.keys()]).toEqual(
      expect.arrayContaining(['deps', 'prod-deps', 'builder', 'runner']),
    );
  });

  it('prod-deps prunes devDependencies from deps', () => {
    const prodDeps = byName.get('prod-deps') ?? '';
    expect(prodDeps).toMatch(/^FROM deps AS prod-deps$/m);
    expect(prodDeps).toMatch(/^RUN npm prune --omit=dev\b/m);
  });

  it('the runner copies node_modules from prod-deps and from nowhere else', () => {
    expect(nodeModulesSources(byName.get('runner') ?? '')).toEqual(['prod-deps']);
  });

  it('the builder keeps its devDependencies: it is playerz-migrator', () => {
    expect(byName.get('builder') ?? '').not.toMatch(/npm prune|--omit=dev/);
  });

  it('no doc or ops script runs npx, npm, tsx or a script in the runtime image', () => {
    const docs = [
      ...globSync('docs/**/*.md'),
      ...globSync('*.md'),
      ...globSync('deploy/**/*.{sh,yml}'),
      ...globSync('ops/**/*.{sh,yml}'),
    ];
    expect(docs.length).toBeGreaterThan(10);
    const offending = docs.flatMap((file) =>
      logicalLines(readFileSync(file, 'utf8'))
        .filter(({ line }) => RUNS_IN_RUNTIME_IMAGE.test(line))
        .map(({ line, n }) => `${file}:${n}: ${line}`),
    );
    expect(offending).toEqual([]);
  });

  // ── Negative controls ──────────────────────────────────────────────
  it('the stage reader and the runbook detector fire on the forms they forbid', () => {
    const old = stages(
      'FROM node AS deps\nRUN npm ci\nFROM deps AS runner\nCOPY --from=builder /app/node_modules ./node_modules\n',
    );
    expect(nodeModulesSources(old.get('runner') ?? '')).toEqual(['builder']);

    expect(RUNS_IN_RUNTIME_IMAGE.test('playerz:local npx tsx scripts/delete-account.ts')).toBe(
      true,
    );
    expect(RUNS_IN_RUNTIME_IMAGE.test('playerz:staging node scripts/x.mjs')).toBe(true);
    expect(RUNS_IN_RUNTIME_IMAGE.test('sudo docker exec playerz-app npx prisma migrate')).toBe(
      true,
    );
    expect(RUNS_IN_RUNTIME_IMAGE.test('docker exec playerz-app node -e "require(\'sharp\')"')).toBe(
      false,
    );
    expect(RUNS_IN_RUNTIME_IMAGE.test('playerz-migrator:local npx tsx scripts/x.ts')).toBe(false);
    expect(RUNS_IN_RUNTIME_IMAGE.test('sudo docker tag playerz:staging playerz:local')).toBe(false);

    // A command split over lines is read whole, from the line it starts on.
    const split = logicalLines(
      'sudo docker run --rm \\\n  --env-file .env \\\n  playerz:local \\\n  npx tsx scripts/x.ts\necho done\n',
    );
    expect(split[0]).toEqual({
      line: 'sudo docker run --rm --env-file .env playerz:local npx tsx scripts/x.ts',
      n: 1,
    });
    expect(split[1]).toEqual({ line: 'echo done', n: 5 });
    expect(RUNS_IN_RUNTIME_IMAGE.test(split[0].line)).toBe(true);
  });
});
