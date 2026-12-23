import {
  busiest,
  busiestTwoHours,
  levelChange,
  levelDomain,
  linePoints,
  percentOf,
} from '@/components/stats/stats-facts';

/** «Прогрес»'s arithmetic on the web (#690): the phone's `StatsFacts` rules. */
describe('stats facts', () => {
  it('a whole percent, and none of nothing', () => {
    expect(percentOf(2, 3)).toBe(67);
    expect(percentOf(0, 0)).toBeNull();
  });

  it('the busiest index is the first of a tie; none when nothing was played', () => {
    expect(busiest([0, 3, 0, 3])).toBe(1);
    expect(busiest([0, 0])).toBeNull();
  });

  it('the busiest two hours run over midnight', () => {
    const hours = Array<number>(24).fill(0);
    hours[23] = 2;
    hours[0] = 2;
    expect(busiestTwoHours(hours)).toBe(23);
    expect(busiestTwoHours([1, 2])).toBeNull();
  });

  it('a level change to two decimals, and none without both ends', () => {
    expect(levelChange(4.1, 4.234)).toBe(0.13);
    expect(levelChange(null, 4)).toBeNull();
  });

  it('the axis: half a level either side, whole, inside 1–7, at least one wide', () => {
    expect(levelDomain([4, 4.5, 4.2])).toEqual([3, 5]);
    expect(levelDomain([7, 7])).toEqual([6, 7]);
    expect(levelDomain([1])).toEqual([1, 2]);
    expect(levelDomain([])).toEqual([1, 7]);
  });

  it('points: time across, the level up; one instant sits in the middle', () => {
    const pts = linePoints(
      [
        { at: '2026-01-01T00:00:00Z', level: 3 },
        { at: '2026-01-11T00:00:00Z', level: 5 },
      ],
      [3, 5],
      100,
      50,
    );
    expect(pts).toEqual([
      { x: 0, y: 50 },
      { x: 100, y: 0 },
    ]);
    expect(linePoints([{ at: '2026-01-01T00:00:00Z', level: 4 }], [3, 5], 100, 50)).toEqual([
      { x: 50, y: 25 },
    ]);
  });
});
