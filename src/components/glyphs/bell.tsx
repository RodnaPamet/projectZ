import { Bell as LucideBell } from 'lucide-react';
import type { SVGProps } from 'react';

/**
 * `Bell` — lucide-react `Bell`, at 18px, the size the vendored glyphs
 * render at. playerz's own: upstream has no glyph by this name (see
 * "Icons" in docs/ui-sync/README.md).
 */
export function Bell(props: SVGProps<SVGSVGElement>) {
  return <LucideBell size={18} {...props} />;
}
