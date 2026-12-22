/**
 * A STOPGAP, NOT A COPY: the old Nucleo module path, answered by the vendored
 * lucide glyph.
 *
 * Upstream replaced the Nucleo set with lucide glyphs under the same names
 * (its #5780), and playerz took the glyphs in #393. One vendored file still
 * imports this path: `src/components/ui/table/table.tsx`. Upstream's table
 * imports `glyphs/chevron-right` now, but every version of it since then
 * carries a comment that check-portable rejects (product vocabulary), so it
 * cannot be copied until upstream rewords it (upstream issue #6707, which
 * lists every comment that blocks a copy). Until then this module keeps the
 * old path working without the Nucleo drawing.
 *
 * It is playerz's own file (no manifest row): upstream has nothing at this path
 * any more. Delete it in the commit that takes table.tsx again.
 */
export { ChevronRight } from '../glyphs/chevron-right';
