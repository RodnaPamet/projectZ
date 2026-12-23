import { Crown as LucideCrown } from 'lucide-react';
import type { SVGProps } from 'react';

/**
 * `Crown` — lucide-react `Crown`, at 18px, the size the vendored glyphs
 * render at. playerz's own: upstream has no glyph by this name (see
 * "Icons" in docs/ui-sync/README.md).
 */
export function Crown(props: SVGProps<SVGSVGElement>) {
  return <LucideCrown size={18} {...props} />;
}
