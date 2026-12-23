import { nounListValues, nounMessage } from '@/lib/sports/noun-list';

import bg from '../../../messages/bg.json';
import en from '../../../messages/en.json';

/**
 * A list of resource nouns in a sentence (#477), against the real catalogues:
 * each noun's forms, joined as each language joins a list.
 */
type Catalogue = typeof bg;
const words = (m: Catalogue) => (key: string) => {
  const [noun, form] = key.split('.') as [keyof Catalogue['nouns'], 'one' | 'many' | 'counted'];
  return m.nouns[noun][form];
};
const translate =
  (tree: Record<string, unknown>) =>
  (key: string, values: Record<string, string | number> = {}) => {
    const v = key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], tree);
    if (typeof v !== 'string') throw new Error(`no ${key}`);
    return v.replace(/\{(\w+)\}/g, (all, n: string) => String(values[n] ?? all));
  };

describe('nounListValues', () => {
  it('Bulgarian: plural and "и", singular and "или", the counted form first, slashes', () => {
    expect(nounListValues(words(bg), 'bg', ['court', 'table', 'hall'])).toEqual({
      Nouns: 'Кортове, маси и зали',
      nouns: 'кортове, маси и зали',
      AnyNoun: 'Корт, маса или зала',
      anyNoun: 'корт, маса или зала',
      countedNouns: 'корта, маси и зали',
      NounSlash: 'Корт / маса / зала',
    });
  });

  it('English: no comma before "and", as the catalogue writes lists', () => {
    expect(
      nounListValues(words(en as unknown as Catalogue), 'en', ['court', 'pitch', 'track']),
    ).toEqual({
      Nouns: 'Courts, pitches and tracks',
      nouns: 'courts, pitches and tracks',
      AnyNoun: 'Court, pitch or track',
      anyNoun: 'court, pitch or track',
      countedNouns: 'courts, pitches and tracks',
      NounSlash: 'Court / pitch / track',
    });
  });

  it('two nouns read without a comma', () => {
    expect(nounListValues(words(bg), 'bg', ['pitch', 'hall']).Nouns).toBe('Игрища и зали');
  });
});

describe('nounMessage', () => {
  const t = translate(bg.admin.courts as unknown as Record<string, unknown>);
  it('one noun reads its own wording; the court its plain key', () => {
    expect(nounMessage(t, words(bg), 'bg', 'court', 'title')).toBe('Кортове');
    expect(nounMessage(t, words(bg), 'bg', 'table', 'title')).toBe('Маси');
    expect(nounMessage(t, words(bg), 'bg', 'hall', 'action.add')).toBe('Добавяне на зала');
  });

  it('several fill the one `several.` wording, values kept', () => {
    expect(nounMessage(t, words(bg), 'bg', 'courtTable', 'action.add')).toBe(
      'Добавяне на корт или маса',
    );
    expect(
      nounMessage(t, words(bg), 'bg', 'courtPitchTrackTableHallRoute', 'truncated', { limit: 200 }),
    ).toBe(
      'Показани са първите 200 (кортове, игрища, писти, маси, зали и трасета). Клубът има повече.',
    );
  });
});

/**
 * The admin copy #724 gave nouns: each binds the namespace its component
 * does, as `admin.courts` above.
 */
describe('nounMessage, the admin copy of #724', () => {
  const ns = (path: string) =>
    translate(
      path
        .split('.')
        .reduce<Record<string, unknown>>(
          (o, k) => o[k] as Record<string, unknown>,
          bg as unknown as Record<string, unknown>,
        ),
    );

  it('the venue plan', () => {
    const t = ns('admin.courts.plan');
    expect(nounMessage(t, words(bg), 'bg', 'track', 'hint')).toBe(
      'Плъзнете писта, за да я преместите. Кръгчетата по страните ѝ я оразмеряват, а кръгчето над нея я завърта.',
    );
    expect(nounMessage(t, words(bg), 'bg', 'pitchRoute', 'empty')).toBe(
      'Още няма нищо на плана. Изберете игрище или трасе отдолу и натиснете «Начертай».',
    );
  });

  it('the weekly series', () => {
    const t = ns('admin.calendar.series');
    expect(nounMessage(t, words(bg), 'bg', 'court', 'form.court')).toBe('Корт');
    expect(nounMessage(t, words(bg), 'bg', 'hall', 'form.court')).toBe('Зала');
    expect(nounMessage(t, words(bg), 'bg', 'courtTable', 'form.court')).toBe('Корт или маса');
  });

  it('the tournament schedule', () => {
    const t = ns('admin.tournaments.draw');
    expect(nounMessage(t, words(bg), 'bg', 'court', 'scheduleTitle')).toBe('Мач на корт');
    expect(nounMessage(t, words(bg), 'bg', 'hall', 'scheduleTitle')).toBe('Мач в зала');
    expect(nounMessage(t, words(bg), 'bg', 'table', 'scheduleProblem')).toBe(
      'Изберете маса, начало и продължителност от поне 15 минути.',
    );
    // Several: a neutral title (no «на» before a hall), the list in the problem.
    expect(nounMessage(t, words(bg), 'bg', 'courtHall', 'scheduleTitle')).toBe('Насрочване на мач');
    expect(nounMessage(t, words(bg), 'bg', 'courtHall', 'scheduleProblem')).toBe(
      'Изберете корт или зала, начало и продължителност от поне 15 минути.',
    );
  });
  it('no list at all reads the neutral wording; a known sport its noun (#724)', () => {
    const courts = ns('admin.courts');
    expect(nounMessage(courts, words(bg), 'bg', null, 'empty.title')).toBe(
      'Още няма места за игра',
    );
    expect(nounMessage(courts, words(bg), 'bg', 'track', 'empty.title')).toBe('Още няма писти');
    expect(nounMessage(courts, words(bg), 'bg', 'court', 'empty.title')).toBe('Още няма кортове');
    expect(nounMessage(courts, words(bg), 'bg', 'courtTable', 'empty.description')).toBe(
      'Добавете корт или маса, за да започнете да приемате резервации.',
    );
    const pricing = ns('admin.pricing');
    expect(nounMessage(pricing, words(bg), 'bg', 'pitch', 'noCourts.description')).toBe(
      'Цените се задават за всяко игрище поотделно.',
    );
    expect(nounMessage(pricing, words(bg), 'bg', null, 'noCourts.title')).toBe(
      'Първо добавете място за игра',
    );
    const tournaments = ns('admin.tournaments');
    expect(nounMessage(tournaments, words(bg), 'bg', 'hall', 'noVenues')).toBe(
      'Първо добавете обект със зали: турнирът се играе в него.',
    );
    const enCourts = translate(en.admin.courts as unknown as Record<string, unknown>);
    expect(
      nounMessage(enCourts, words(en as unknown as Catalogue), 'en', 'pitchTrack', 'needVenue'),
    ).toBe('Add a venue first. Pitches and tracks are added to a venue.');
  });
});
