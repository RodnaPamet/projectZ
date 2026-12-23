import { Image as LucideImage } from 'lucide-react';
import type { SVGProps } from 'react';

/**
 * `Photo` — lucide-react `Image`, at 18px, the size the vendored glyphs
 * render at. playerz's own: upstream has no glyph by this name (see
 * "Icons" in docs/ui-sync/README.md).
 */
export function Photo(props: SVGProps<SVGSVGElement>) {
  return <LucideImage size={18} {...props} />;
}
