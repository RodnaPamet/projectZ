/**
 * Where the drill authoring files are, and how to load an animation script.
 * Shared by sheet.ts and build.ts.
 *
 *   scripts/drills/texts/<sport>.json        the content team's texts (read only)
 *   scripts/drills/anim/<sport>/<id>.ts      one animation per drill (export default)
 */
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import type { Animation } from '../../src/lib/drills/motion';

export const DRILLS_DIR = path.dirname(new URL(import.meta.url).pathname);
export const ANIM_DIR = path.join(DRILLS_DIR, 'anim');
export const TEXTS_DIR = path.join(DRILLS_DIR, 'texts');

/** The sports that have a texts file or an animation directory, lower case. */
export function sportsOnDisk(textsDir = TEXTS_DIR): string[] {
  const sports = new Set<string>();
  if (existsSync(textsDir)) {
    for (const f of readdirSync(textsDir))
      if (f.endsWith('.json')) sports.add(f.replace(/\.json$/, ''));
  }
  if (existsSync(ANIM_DIR)) {
    for (const d of readdirSync(ANIM_DIR, { withFileTypes: true }))
      if (d.isDirectory()) sports.add(d.name);
  }
  return [...sports].sort();
}

/** A sport's animation scripts, by drill id. */
export function animationFiles(sport: string): Map<string, string> {
  const dir = path.join(ANIM_DIR, sport);
  const files = new Map<string, string>();
  if (!existsSync(dir)) return files;
  for (const f of readdirSync(dir).sort()) {
    if (f.endsWith('.ts')) files.set(f.replace(/\.ts$/, ''), path.join(dir, f));
  }
  return files;
}

/** The script that animates `id`, in whichever sport's directory it is. */
export function animationFile(id: string): string | null {
  if (!existsSync(ANIM_DIR)) return null;
  for (const sport of readdirSync(ANIM_DIR)) {
    const file = path.join(ANIM_DIR, sport, `${id}.ts`);
    if (existsSync(file)) return file;
  }
  return null;
}

/** An animation script's default export. */
export async function loadAnimation(file: string): Promise<Animation> {
  const mod = (await import(pathToFileURL(file).href)) as { default?: unknown };
  // tsx hands an ES module's default through a CommonJS wrapper sometimes.
  const value = (mod.default as { default?: unknown } | undefined)?.default ?? mod.default;
  if (value === undefined || value === null || typeof value !== 'object') {
    throw new Error(`${path.relative(process.cwd(), file)} has no default export (the animation)`);
  }
  return value as Animation;
}
