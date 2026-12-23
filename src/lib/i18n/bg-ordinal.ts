/**
 * THE ENDING OF A BULGARIAN ORDINAL WRITTEN IN DIGITS (#795): «12-и», «1-ви».
 *
 * CLDR gives Bulgarian one ordinal category, `other`, so ICU's
 * `selectordinal` cannot pick the ending the way it picks English's
 * 1st/2nd/3rd. The ending is the part of the word the digits leave out: what
 * is written after the hyphen is what the ordinal adds to the number, so
 * «пет» → «пети» is «5-и», but «три» → «трети» is «3-ти» and «седем» →
 * «седми» is «7-ми». Masculine, as the owner wrote it («12-и в България»):
 * the place of a player.
 *
 *   ends in 1        първи        -ви    (21-ви, 101-ви)
 *   ends in 2        втори        -ри
 *   ends in 3, 4     трети        -ти
 *   ends in 7, 8     седми, осми  -ми
 *   11–19, and the rest of the units and tens  -и  (12-и, 20-и, 110-и)
 *   a round hundred  стотен       -тен   (100-тен, 300-тен, 1100-тен)
 *   a round thousand хиляден      -ден
 *   a round million  милионен     -ен
 *
 * The key, not the letters, comes back: the message catalogue holds the
 * letters (`{suffix, select, vi {ви} …}`), as it holds every word the UI says.
 */
export type BgOrdinalSuffix = 'vi' | 'ri' | 'ti' | 'mi' | 'ten' | 'den' | 'en' | 'other';

export function bgOrdinalSuffix(n: number): BgOrdinalSuffix {
  const whole = Math.abs(Math.trunc(n));
  const lastTwo = whole % 100;
  if (lastTwo >= 11 && lastTwo <= 19) return 'other';
  switch (whole % 10) {
    case 1:
      return 'vi';
    case 2:
      return 'ri';
    case 3:
    case 4:
      return 'ti';
    case 7:
    case 8:
      return 'mi';
    case 0:
      if (whole === 0 || lastTwo !== 0) return 'other';
      if (whole % 1000 !== 0) return 'ten';
      return whole % 1_000_000 !== 0 ? 'den' : 'en';
    default:
      return 'other';
  }
}
