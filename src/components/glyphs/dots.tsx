import { Ellipsis as LucideEllipsis } from 'lucide-react';
import type { SVGProps } from 'react';

/**
 * `Dots` — lucide-react `Ellipsis`, at 18px, the size the vendored glyphs
 * render at. playerz's own: upstream has no glyph by this name (see
 * "Icons" in docs/ui-sync/README.md).
 */
export function Dots(props: SVGProps<SVGSVGElement>) {
  return <LucideEllipsis size={18} {...props} />;
}
