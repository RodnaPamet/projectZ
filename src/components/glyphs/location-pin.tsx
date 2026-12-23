import { MapPin as LucideMapPin } from 'lucide-react';
import type { SVGProps } from 'react';

/**
 * `LocationPin` — lucide-react `MapPin`, at 18px, the size the vendored glyphs
 * render at. playerz's own: upstream has no glyph by this name (see
 * "Icons" in docs/ui-sync/README.md).
 */
export function LocationPin(props: SVGProps<SVGSVGElement>) {
  return <LucideMapPin size={18} {...props} />;
}
