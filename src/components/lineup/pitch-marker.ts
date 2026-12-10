import type { LineupMarker, LineupView } from '@/app-layer/usecases/lineup';

/**
 * What one marker on a drawn pitch shows, whether it stands on a booking's
 * lineup (#750) or a saved team (#751).
 */
export interface PitchMarker {
  key: string;
  kind: 'OPEN' | 'PLAYER' | 'INVITED';
  /** The position (`GK`, `CB`, …). */
  code: string;
  /** On the normalised pitch: x across, y from side A's goal (0) to side B's (1). */
  x: number;
  y: number;
  kit: string;
  number: number | null;
  captain: boolean;
  name: string | null;
  avatarUrl: string | null;
  isYou: boolean;
  askedByYou: boolean;
  /** The host's: waiting asks for a «?». */
  requests: number | null;
}

export function markersOf(view: LineupView): PitchMarker[] {
  return view.markers.map((m: LineupMarker) => ({
    key: m.slotId,
    kind: m.kind,
    code: m.code,
    x: m.x,
    y: m.y,
    kit: m.side === 'A' ? view.kitA : view.kitB,
    number: m.number,
    captain: m.captain,
    name: m.person?.name ?? null,
    avatarUrl: m.person?.avatarUrl ?? null,
    isYou: m.person?.isYou ?? false,
    askedByYou: m.askedByYou,
    requests: m.requests,
  }));
}

/** White on a dark shirt, near-black on a light one (relative luminance). */
export function inkOn(kit: string): string {
  const v = Number.parseInt(kit.replace('#', ''), 16);
  if (!Number.isFinite(v)) return '#ffffff';
  const r = ((v >> 16) & 0xff) / 255;
  const g = ((v >> 8) & 0xff) / 255;
  const b = (v & 0xff) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.6 ? '#101016' : '#ffffff';
}
