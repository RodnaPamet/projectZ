import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * ONE COPY OF RADIX'S SHARED-STATE PACKAGES (#727).
 *
 * Radix pins its internals at exact versions, so a dialog and a popover from
 * different releases each bring their own `react-dismissable-layer`. That one
 * package is not a thin wrapper: it keeps the STACK of open layers that
 * decides which one an outside click or Escape belongs to. Two copies are two
 * stacks, and a popover opened inside a dialog registers where the dialog
 * cannot see it. inflect measured exactly that (#4020): the popover's content
 * never mounted, in a Combobox inside a Modal, with no error anywhere.
 * `react-focus-scope` holds the same kind of state for trapped focus.
 *
 * That is why Dependabot's single bumps of `react-dialog` and
 * `react-radio-group` (#655, #660, #770, #772) could only fail, and why the
 * radix packages now move as one Dependabot group. This holds the result: the
 * lockfile installs ONE copy of each. Thin wrappers (`react-primitive`,
 * `react-slot`) may be duplicated harmlessly and are not checked, so the next
 * bump is not a bigger negotiation than it needs to be.
 *
 * If this fails, bump the radix packages together to one release train and
 * run `npm dedupe`; `npm ls @radix-ui/react-dismissable-layer` should then
 * show one version. An `overrides` pin, as inflect carries, is the fallback
 * when the train cannot be matched.
 */

const SHARED_STATE = ['@radix-ui/react-dismissable-layer', '@radix-ui/react-focus-scope'];

interface Lockfile {
  packages: Record<string, { version?: string }>;
}

const lock = JSON.parse(readFileSync(join(process.cwd(), 'package-lock.json'), 'utf8')) as Lockfile;

/** Every installed copy of `name`: its path in node_modules and its version. */
function copies(name: string): string[] {
  return Object.entries(lock.packages)
    .filter(([path]) => path === `node_modules/${name}` || path.endsWith(`/node_modules/${name}`))
    .map(([path, entry]) => `${path}@${entry.version ?? '?'}`);
}

describe('radix installs one stack of open layers', () => {
  it.each(SHARED_STATE)('%s has exactly one copy in the lockfile', (name) => {
    // On failure the received array lists each copy and the version it is at.
    expect(copies(name)).toHaveLength(1);
  });
});
