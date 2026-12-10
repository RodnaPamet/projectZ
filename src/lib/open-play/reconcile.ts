import type { LineupSide } from '@prisma/client';

/** What stands on a position: a player on the booking, an invited one, or «?». */
export type OccupantKind = 'PLAYER' | 'INVITED' | 'OPEN';

export interface SlotRow {
  id: string;
  side: LineupSide;
  index: number;
  userId: string | null;
  number: number | null;
  captain: boolean;
}

/**
 * Who stands in each slot now. `present` is everybody on the booking, the
 * booker first; `invited` holds the people whose invitation holds a place.
 * Pure: the same rows give the same answer on every read.
 */
export function reconcile(
  slots: readonly SlotRow[],
  present: readonly string[],
  invited: readonly string[],
): Map<string, { kind: OccupantKind; userId: string | null }> {
  const ordered = [...slots].sort((a, b) =>
    a.side === b.side ? a.index - b.index : a.side === 'A' ? -1 : 1,
  );
  const isPresent = new Set(present);
  const isInvited = new Set(invited);
  const out = new Map<string, { kind: OccupantKind; userId: string | null }>();
  const placed = new Set<string>();

  for (const s of ordered) {
    if (s.userId && !placed.has(s.userId) && (isPresent.has(s.userId) || isInvited.has(s.userId))) {
      out.set(s.id, { kind: isPresent.has(s.userId) ? 'PLAYER' : 'INVITED', userId: s.userId });
      placed.add(s.userId);
    }
  }
  const free = () => ordered.find((s) => !out.has(s.id));
  for (const [list, kind] of [
    [present, 'PLAYER'],
    [invited, 'INVITED'],
  ] as const) {
    for (const userId of list) {
      if (placed.has(userId)) continue;
      const slot = free();
      if (!slot) break;
      out.set(slot.id, { kind, userId });
      placed.add(userId);
    }
  }
  for (const s of ordered) if (!out.has(s.id)) out.set(s.id, { kind: 'OPEN', userId: null });
  return out;
}
