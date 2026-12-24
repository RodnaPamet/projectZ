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

/** What `reconcile` needs of a slot: where it is, and who the host put there. */
export type SlotPlace = Pick<SlotRow, 'id' | 'side' | 'index' | 'userId'>;

/**
 * Who stands in each slot now. `present` is everybody on the booking, the
 * booker first; `invited` holds the people whose invitation holds a place.
 * Pure: the same rows give the same answer on every read.
 *
 * `prefer` is the half each person plays on in a game with sides (#796,
 * `@/lib/open-play/sides`): somebody the host has not put anywhere stands on
 * the first free slot of their own half, and only when it has none, on the
 * first free one of the other. Without it, the first free slot, side A first.
 */
export function reconcile(
  slots: readonly SlotPlace[],
  present: readonly string[],
  invited: readonly string[],
  prefer?: ReadonlyMap<string, LineupSide>,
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
  const free = (side: LineupSide | undefined) =>
    (side ? ordered.find((s) => !out.has(s.id) && s.side === side) : undefined) ??
    ordered.find((s) => !out.has(s.id));
  for (const [list, kind] of [
    [present, 'PLAYER'],
    [invited, 'INVITED'],
  ] as const) {
    for (const userId of list) {
      if (placed.has(userId)) continue;
      const slot = free(prefer?.get(userId));
      if (!slot) break;
      out.set(slot.id, { kind, userId });
      placed.add(userId);
    }
  }
  for (const s of ordered) if (!out.has(s.id)) out.set(s.id, { kind: 'OPEN', userId: null });
  return out;
}
