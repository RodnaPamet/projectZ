import { ShieldUser as LucideShieldUser } from 'lucide-react';
import type { SVGProps } from 'react';

/**
 * `ShieldUser` — lucide-react `ShieldUser`, at 18px, the size the vendored glyphs
 * render at. playerz's own: upstream has no glyph by this name (see
 * "Icons" in docs/ui-sync/README.md).
 */
export function ShieldUser(props: SVGProps<SVGSVGElement>) {
  return <LucideShieldUser size={18} {...props} />;
}
