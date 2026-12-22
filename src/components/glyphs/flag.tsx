import { Flag as LucideFlag } from 'lucide-react';
import type { SVGProps } from 'react';

/**
 * `Flag` — lucide-react `Flag`, at 18px, the size the vendored glyphs
 * render at. playerz's own: upstream has no glyph by this name (see
 * "Icons" in docs/ui-sync/README.md).
 */
export function Flag(props: SVGProps<SVGSVGElement>) {
  return <LucideFlag size={18} {...props} />;
}
