import axe from 'axe-core';

/**
 * WCAG 2.5.3 (Label in Name) in a rendered test, asked the way the E2E gate
 * asks it: axe's own `label-content-name-mismatch` rule, run over the jsdom
 * tree (#727).
 *
 * axe 4.14 took the rule out of `experimental`, and the E2E gate's
 * `wcag21a` tag has selected it all along, so a bump of `@axe-core/playwright`
 * turned 210 nodes red at once: buttons whose `aria-label` did not contain the
 * text they SHOW. The fix for each is a few characters, and the E2E run that
 * catches a regression is a full build away, so the suites that own those
 * buttons run the same rule here, where it costs milliseconds.
 *
 * WHAT THE RULE COMPARES, read from axe's source rather than guessed: the
 * element's text node by node as it is on SCREEN (`aria-hidden` does not take
 * text out of scope: a sighted user still reads it), split into words, must
 * appear as a run of words in the accessible name. Two spans with no
 * whitespace between them are ONE word to it ("21:0024 €"), whatever margin
 * draws them apart. It applies only to an element named by `aria-label` or
 * `aria-labelledby`; a widget named by its content passes by construction.
 *
 * ONE ADAPTATION, and why it is safe. Before comparing, the rule drops text
 * set in an icon font (a "ligature"), which it detects by drawing glyphs on a
 * canvas. jsdom has no canvas, so that probe throws and axe reports every node
 * as "incomplete", which would make this check pass on anything. With
 * `occurrenceThreshold: 0` axe decides from its per-font tally before it
 * draws, and with no ligature seen that tally says "not a ligature font". The
 * stub below only lets axe fetch a context it then never draws on. playerz
 * sets no text in an icon font, so nothing the real rule would skip is
 * compared here.
 *
 * `axe.configure` REPLACES a check's options rather than merging into them
 * (a bare `{ occurrenceThreshold: 0 }` drops `pixelThreshold` and the
 * `valueTextRoles` whose mismatch axe calls "incomplete", not a violation).
 * So the call below starts from the check's own defaults, read back from axe
 * after a reset, and changes only `occurrenceThreshold` (3 at the gate). The
 * defaults are not copied here, so an axe bump that changes them is followed,
 * not frozen. axe is reset again afterwards, so no other suite inherits it.
 */
const CHECK = 'label-content-name-mismatch';

/** The check's options as axe ships them, after `axe.reset()` undid any configure. */
function shippedOptions(): Record<string, unknown> {
  axe.reset();
  // axe exposes no public reader for a check's options; `_audit` is its own
  // loaded audit, the object `configure` writes to.
  const audit = (axe as unknown as { _audit?: { checks?: Record<string, { options?: unknown }> } })
    ._audit;
  const options = audit?.checks?.[CHECK]?.options;
  if (!options || typeof options !== 'object') {
    // Fail loudly: guessing the defaults is the bug this replaces.
    throw new Error(`axe ${axe.version}: no default options for ${CHECK}`);
  }
  return options as Record<string, unknown>;
}

export async function labelInNameViolations(root: Element): Promise<string[]> {
  axe.configure({
    checks: [{ id: CHECK, options: { ...shippedOptions(), occurrenceThreshold: 0 } }],
  });
  const proto = window.HTMLCanvasElement.prototype;
  const getContext = proto.getContext;
  proto.getContext = function (this: HTMLCanvasElement) {
    return { canvas: this } as unknown as CanvasRenderingContext2D;
  } as unknown as typeof proto.getContext;
  try {
    const result = await axe.run(root, { runOnly: [CHECK] });
    // An "incomplete" is a check that could not decide, which here would mean
    // the adaptation above stopped working: fail on it rather than pass.
    return [
      ...result.violations.flatMap((r) => r.nodes.map((n) => `mismatch: ${n.html}`)),
      ...result.incomplete.flatMap((r) => r.nodes.map((n) => `undecided: ${n.html}`)),
    ];
  } finally {
    proto.getContext = getContext;
    axe.reset();
  }
}
