import { Mail as LucideMail } from 'lucide-react';
import type { SVGProps } from 'react';

/**
 * `Envelope` — lucide-react `Mail`, at 18px, the size the vendored glyphs
 * render at. playerz's own: upstream has no glyph by this name (see
 * "Icons" in docs/ui-sync/README.md).
 */
export function Envelope(props: SVGProps<SVGSVGElement>) {
  return <LucideMail size={18} {...props} />;
}
