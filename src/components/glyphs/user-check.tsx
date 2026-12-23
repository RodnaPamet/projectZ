import { UserCheck as LucideUserCheck } from 'lucide-react';
import type { SVGProps } from 'react';

/**
 * `UserCheck` — lucide-react `UserCheck`, at 18px, the size the vendored glyphs
 * render at. playerz's own: upstream has no glyph by this name (see
 * "Icons" in docs/ui-sync/README.md).
 */
export function UserCheck(props: SVGProps<SVGSVGElement>) {
  return <LucideUserCheck size={18} {...props} />;
}
