import { globSync, readFileSync } from 'node:fs';

/**
 * THE BUILD CONTEXT CARRIES THE SOURCE, NOT THE CHECKOUT (#781).
 *
 * The builder's `COPY . .` copies whatever `docker build .` sends. Without a
 * .dockerignore that was a developer checkout whole: its node_modules and
 * .next, .git, test reports and every .env* file, so a local .env with real
 * keys landed in the builder layers and in playerz-migrator, which is that
 * stage. Each rule below is one way the file quietly stops doing its job:
 *
 *   - a secret or a local build output is sent again;
 *   - a pattern grows to cover something the build reads (src/content, the
 *     legal texts in content/, scripts/ for the prebuild and the runbooks),
 *     and the image builds but a page 404s or a runbook script is missing.
 *
 * Matching follows Docker's rules: patterns are relative to the context root,
 * `*` stays inside one path segment, `**` crosses them, a pattern that matches
 * a directory drops everything under it, and the last matching line wins, so
 * a `!` line puts a path back.
 */

type Rule = { re: RegExp; keep: boolean };

function globToRegExp(glob: string): RegExp {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      i++;
      if (glob[i + 1] === '/') {
        i++;
        re += '(?:.*/)?';
      } else {
        re += '.*';
      }
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  // A match on a directory covers everything below it.
  return new RegExp(`^${re}(?:/.*)?$`);
}

function parse(src: string): Rule[] {
  return src
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => {
      const keep = l.startsWith('!');
      const pattern = (keep ? l.slice(1) : l).replace(/^\/+/, '').replace(/\/+$/, '');
      return { re: globToRegExp(pattern), keep };
    });
}

function sent(rules: Rule[], file: string): boolean {
  let out = true;
  for (const { re, keep } of rules) if (re.test(file)) out = keep;
  return out;
}

const RULES = parse(readFileSync('.dockerignore', 'utf8'));
const DOCKERFILE = readFileSync('Dockerfile', 'utf8');

/** What the Dockerfile takes from the context: `COPY <src>… <dst>` with no --from. */
function contextCopies(src: string): string[] {
  return [...src.matchAll(/^COPY (?!--from)([^\n]+)$/gm)].flatMap((m) => {
    const args = m[1].split(/\s+/).filter((a) => !a.startsWith('--'));
    return args.slice(0, -1).filter((a) => a !== '.');
  });
}

/** What the runner takes from the builder that the builder got from the context. */
function runnerCopiesFromBuilder(src: string): string[] {
  return [...src.matchAll(/^COPY --from=builder [^\n]*?\/app\/(\S+)/gm)]
    .map((m) => m[1])
    .filter((p) => p !== '.next' && p !== 'node_modules');
}

/** Build outputs under a kept directory, made again by every build. */
const REGENERATED = ['public/maplibre', 'scripts/drills/out'];

describe('.dockerignore sends the source and not the checkout', () => {
  it('the parser found the rules', () => {
    expect(RULES.length).toBeGreaterThan(20);
    expect(contextCopies(DOCKERFILE)).toEqual(
      expect.arrayContaining(['package.json', 'package-lock.json', 'prisma', 'prisma.config.ts']),
    );
    expect(runnerCopiesFromBuilder(DOCKERFILE)).toEqual(
      expect.arrayContaining(['public', 'content', 'src/content']),
    );
  });

  it('no secret and no local build or test output is sent', () => {
    const never = [
      '.env',
      '.env.local',
      '.env.production',
      '.env.production.local',
      '.env.test',
      '.env.staging',
      'AuthKey_ABCDE12345.p8',
      'key.pem',
      // Docker roots a bare pattern, so these need `**/` in .dockerignore.
      'prisma/.env',
      'scripts/.env.local',
      'public/AuthKey_ABCDE12345.p8',
      'content/key.pem',
      'src/server.key',
      'src/debug.log',
      'node_modules/next/package.json',
      '.next/BUILD_ID',
      '.git/HEAD',
      'coverage/lcov.info',
      'test-results/x/trace.zip',
      'playwright-report/index.html',
      '.claude/settings.local.json',
      '.media/venues/a.jpg',
      '.perf/run.json',
      'tsconfig.tsbuildinfo',
      'public/maplibre/maplibre-gl-worker.mjs',
      'src/app/.DS_Store',
    ];
    expect(never.filter((f) => sent(RULES, f))).toEqual([]);
  });

  it('everything the Dockerfile copies is sent', () => {
    const needed = [...contextCopies(DOCKERFILE), ...runnerCopiesFromBuilder(DOCKERFILE)];
    expect(needed.filter((f) => !sent(RULES, f))).toEqual([]);
  });

  it('the build and the runbook scripts have every file they read', () => {
    const roots = [
      'package.json',
      'package-lock.json',
      'next.config.mjs',
      'tsconfig.json',
      'postcss.config.mjs',
      'tailwind.config.ts',
      'prisma.config.ts',
      // Tailwind's automatic source scan skips what .gitignore lists.
      '.gitignore',
    ];
    const tree = globSync('{src,content,messages,prisma,public,scripts}/**/*').filter(
      (f) => !REGENERATED.some((r) => f === r || f.startsWith(`${r}/`)),
    );
    expect(tree.length).toBeGreaterThan(500);
    expect(tree).toEqual(expect.arrayContaining(['src/content/drills', 'content/legal']));
    expect([...roots, ...tree].filter((f) => !sent(RULES, f))).toEqual([]);
  });

  // ── Negative control ──────────────────────────────────────────────
  it('the matcher reads patterns the way Docker does', () => {
    const rules = parse('*.md\n.env*\n!.env.example\ndocs\n**/.DS_Store\n');
    expect(sent(rules, 'README.md')).toBe(false);
    expect(sent(rules, 'content/legal/bg/terms.md')).toBe(true); // `*` stays in one segment
    expect(sent(rules, '.env.local')).toBe(false);
    expect(sent(rules, '.env.example')).toBe(true); // the last match wins
    expect(sent(rules, 'docs/perf/README.md')).toBe(false); // a directory drops its contents
    expect(sent(rules, 'src/docs/x.ts')).toBe(true); // patterns are rooted
    expect(sent(rules, '.DS_Store')).toBe(false); // `**/` matches zero directories
    expect(sent(rules, 'src/a/.DS_Store')).toBe(false);
  });
});
