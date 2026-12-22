import { Smartphone as LucideSmartphone } from 'lucide-react';
import type { SVGProps } from 'react';

/**
 * `MobilePhone` — lucide-react `Smartphone`, at 18px, the size the vendored glyphs
 * render at. playerz's own: upstream has no glyph by this name (see
 * "Icons" in docs/ui-sync/README.md).
 */
export function MobilePhone(props: SVGProps<SVGSVGElement>) {
  return <LucideSmartphone size={18} {...props} />;
}
