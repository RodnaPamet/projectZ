import { UserSearch as LucideUserSearch } from 'lucide-react';
import type { SVGProps } from 'react';

/**
 * `UserSearch` — lucide-react `UserSearch`, at 18px, the size the vendored glyphs
 * render at. playerz's own: upstream has no glyph by this name (see
 * "Icons" in docs/ui-sync/README.md).
 */
export function UserSearch(props: SVGProps<SVGSVGElement>) {
  return <LucideUserSearch size={18} {...props} />;
}
