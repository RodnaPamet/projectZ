import { bgOrdinalSuffix } from '@/lib/i18n/bg-ordinal';

/** «12-и в България» (#795): the ending after the digits is what the ordinal adds. */
describe('bgOrdinalSuffix', () => {
  it.each([
    [1, 'vi'],
    [2, 'ri'],
    [3, 'ti'],
    [4, 'ti'],
    [5, 'other'],
    [6, 'other'],
    [7, 'mi'],
    [8, 'mi'],
    [9, 'other'],
    [10, 'other'],
    [11, 'other'],
    [12, 'other'],
    [17, 'other'],
    [20, 'other'],
    [21, 'vi'],
    [22, 'ri'],
    [23, 'ti'],
    [27, 'mi'],
    [100, 'ten'],
    [101, 'vi'],
    [110, 'other'],
    [111, 'other'],
    [300, 'ten'],
    [1000, 'den'],
    [1100, 'ten'],
    [2000, 'den'],
    [1_000_000, 'en'],
  ] as const)('%i → %s', (n, suffix) => {
    expect(bgOrdinalSuffix(n)).toBe(suffix);
  });
});
