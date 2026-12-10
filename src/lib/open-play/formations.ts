/**
 * FOOTBALL FORMATIONS for the lineup builder (#750, owner 2026-12-10).
 *
 * A football game is drawn as one pitch with both halves: side A attacks up,
 * side B down. Each preset lists ONE half's positions, from its own goal line
 * (y = 0) to the halfway line (y = 0.5), left to right (x 0–1); side B is the
 * same mirrored (y → 1 - y, x → 1 - x), so the two goalkeepers face each other.
 *
 * Coordinates are on a normalised pitch, so every client draws them on its
 * own picture of one. Codes are positions, not people: GK, CB, LB, RB, DM, CM,
 * LM, RM, AM, LW, RW, ST, and DEF / MID / FWD for the small formats, where a
 * five-a-side "left back" says more than anybody means.
 */

export type FootballFormat = 5 | 8 | 11;
export const FOOTBALL_FORMATS: readonly FootballFormat[] = [5, 8, 11];

export type PositionCode =
  | 'GK'
  | 'DEF'
  | 'MID'
  | 'FWD'
  | 'LB'
  | 'CB'
  | 'RB'
  | 'LWB'
  | 'RWB'
  | 'DM'
  | 'CM'
  | 'LM'
  | 'RM'
  | 'AM'
  | 'LW'
  | 'RW'
  | 'ST';

export interface FormationSlot {
  code: PositionCode;
  /** 0 = the touchline on the side's left, 1 = its right. */
  x: number;
  /** 0 = the side's own goal line, 0.5 = the halfway line. */
  y: number;
}

export interface Formation {
  /** «1-2-1», «4-4-2»: outfield lines from the back, as players say them. */
  id: string;
  slots: readonly FormationSlot[];
}

const GK: FormationSlot = { code: 'GK', x: 0.5, y: 0.05 };

/** A line of `codes` across the pitch at depth `y`, evenly spaced. */
function line(y: number, codes: readonly PositionCode[]): FormationSlot[] {
  const n = codes.length;
  return codes.map((code, i) => ({ code, x: round((i + 1) / (n + 1)), y }));
}

function round(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function formation(id: string, lines: ReadonlyArray<readonly PositionCode[]>): Formation {
  // Lines spread from just in front of the goalkeeper to just short of halfway.
  const first = 0.16;
  const last = 0.43;
  const step = lines.length > 1 ? (last - first) / (lines.length - 1) : 0;
  return {
    id,
    slots: [GK, ...lines.flatMap((codes, i) => line(round(first + i * step), codes))],
  };
}

/** Per size, the formations a host may pick; the first is the default. */
export const FORMATIONS: Readonly<Record<FootballFormat, readonly Formation[]>> = {
  5: [
    formation('2-2', [
      ['DEF', 'DEF'],
      ['FWD', 'FWD'],
    ]),
    formation('1-2-1', [['DEF'], ['MID', 'MID'], ['FWD']]),
    formation('2-1-1', [['DEF', 'DEF'], ['MID'], ['FWD']]),
  ],
  8: [
    formation('3-3-1', [['LB', 'CB', 'RB'], ['LM', 'CM', 'RM'], ['ST']]),
    formation('3-2-2', [
      ['LB', 'CB', 'RB'],
      ['CM', 'CM'],
      ['ST', 'ST'],
    ]),
    formation('2-3-2', [
      ['CB', 'CB'],
      ['LM', 'CM', 'RM'],
      ['ST', 'ST'],
    ]),
  ],
  11: [
    formation('4-4-2', [
      ['LB', 'CB', 'CB', 'RB'],
      ['LM', 'CM', 'CM', 'RM'],
      ['ST', 'ST'],
    ]),
    formation('4-3-3', [
      ['LB', 'CB', 'CB', 'RB'],
      ['CM', 'CM', 'CM'],
      ['LW', 'ST', 'RW'],
    ]),
    formation('4-2-3-1', [['LB', 'CB', 'CB', 'RB'], ['DM', 'DM'], ['LM', 'AM', 'RM'], ['ST']]),
    formation('3-5-2', [
      ['CB', 'CB', 'CB'],
      ['LWB', 'CM', 'CM', 'CM', 'RWB'],
      ['ST', 'ST'],
    ]),
  ],
};

/** The formation `id` for `format`, or the format's default. */
export function formationOf(format: FootballFormat, id: string | null | undefined): Formation {
  const list = FORMATIONS[format];
  return list.find((f) => f.id === id) ?? list[0]!;
}

/** Whether `format` fits a court of `capacity` players (both sides on it). */
export function formatFits(format: FootballFormat, capacity: number): boolean {
  return format * 2 <= capacity;
}

/** The sports a lineup is drawn for. */
export const LINEUP_SPORTS = ['FOOTBALL5', 'FOOTBALL'] as const;
export function hasLineup(sport: string): boolean {
  return (LINEUP_SPORTS as readonly string[]).includes(sport);
}

/** Side B is side A turned round: its goal at the top. */
export function mirrored(slot: FormationSlot): FormationSlot {
  return { code: slot.code, x: round(1 - slot.x), y: round(1 - slot.y) };
}
