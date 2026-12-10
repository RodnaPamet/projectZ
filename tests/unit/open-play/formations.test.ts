import {
  FOOTBALL_FORMATS,
  FORMATIONS,
  formatFits,
  formationOf,
  mirrored,
} from '@/lib/open-play/formations';
import { reconcile, type SlotRow } from '@/lib/open-play/reconcile';

describe('football formations (#750)', () => {
  it.each(FOOTBALL_FORMATS)(
    'every %i-a-side formation has %i places, one goalkeeper, in its half',
    (n) => {
      for (const f of FORMATIONS[n]) {
        expect({ id: f.id, places: f.slots.length }).toEqual({ id: f.id, places: n });
        expect(f.slots.filter((s) => s.code === 'GK')).toHaveLength(1);
        for (const s of f.slots) {
          expect(s.x).toBeGreaterThan(0);
          expect(s.x).toBeLessThan(1);
          expect(s.y).toBeGreaterThanOrEqual(0);
          expect(s.y).toBeLessThan(0.5);
        }
        // Ids are what players say: the outfield lines add up.
        expect(f.id.split('-').reduce((a, x) => a + Number(x), 0)).toBe(n - 1);
      }
    },
  );

  it('an unknown formation is the size default; side B faces side A', () => {
    expect(formationOf(11, 'nonsense').id).toBe('4-4-2');
    expect(mirrored({ code: 'GK', x: 0.5, y: 0.05 })).toEqual({ code: 'GK', x: 0.5, y: 0.95 });
  });

  it('a size fits a court that holds both sides', () => {
    expect(formatFits(5, 10)).toBe(true);
    expect(formatFits(8, 10)).toBe(false);
    expect(formatFits(11, 22)).toBe(true);
  });
});

describe('reconcile: who stands where (#750)', () => {
  const slots = (n: number, assigned: Record<number, string> = {}): SlotRow[] =>
    Array.from({ length: n }, (_, i) => ({
      id: `s${i}`,
      side: i < n / 2 ? 'A' : 'B',
      index: i < n / 2 ? i : i - n / 2,
      userId: assigned[i] ?? null,
      number: null,
      captain: false,
    }));

  it('keeps the host’s assignment, fills the rest in order, leaves «?»', () => {
    const out = reconcile(slots(4, { 3: 'u2' }), ['booker', 'u2', 'u3'], []);
    expect(out.get('s3')).toEqual({ kind: 'PLAYER', userId: 'u2' });
    expect(out.get('s0')).toEqual({ kind: 'PLAYER', userId: 'booker' });
    expect(out.get('s1')).toEqual({ kind: 'PLAYER', userId: 'u3' });
    expect(out.get('s2')).toEqual({ kind: 'OPEN', userId: null });
  });

  it('an assignment of somebody who left is free; an invited person holds a place', () => {
    const out = reconcile(slots(4, { 1: 'gone' }), ['booker'], ['inv']);
    expect(out.get('s1')).toEqual({ kind: 'INVITED', userId: 'inv' });
    expect([...out.values()].filter((o) => o.kind === 'OPEN')).toHaveLength(2);
  });

  it('a person stands in one place even when assigned twice', () => {
    const out = reconcile(slots(4, { 0: 'u1', 2: 'u1' }), ['u1'], []);
    expect([...out.values()].filter((o) => o.userId === 'u1')).toHaveLength(1);
  });
});
