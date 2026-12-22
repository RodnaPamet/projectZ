import { fireEvent, render, screen } from '@testing-library/react';

import { LineupPitch } from '@/components/lineup/LineupPitch';
import type { PitchMarker } from '@/components/lineup/pitch-marker';

import { withIntl } from '../helpers/intl';
import { labelInNameViolations } from '../helpers/label-in-name';

/**
 * The drawn pitch (#750) against the real Bulgarian catalogue: a free place
 * reads «?» and says so to a screen reader, a taken place shows its player or,
 * hidden from an outsider (#668), its position — never «?»; a tap reaches the
 * caller only when it gave `onTap`.
 */
const base: Omit<PitchMarker, 'key' | 'kind' | 'code'> = {
  x: 0.5,
  y: 0.05,
  kit: '#6D3FE8',
  number: null,
  captain: false,
  name: null,
  avatarUrl: null,
  isYou: false,
  askedByYou: false,
  requests: null,
};
const markers: PitchMarker[] = [
  {
    ...base,
    key: 'gk',
    kind: 'PLAYER',
    code: 'GK',
    name: 'Георги Иванов',
    number: 1,
    captain: true,
  },
  { ...base, key: 'cb', kind: 'PLAYER', code: 'CB', y: 0.16 },
  { ...base, key: 'st', kind: 'OPEN', code: 'ST', y: 0.43 },
];
/** Shown in full: an initial in the circle, a number, the captain's mark and a «?»'s asks. */
const crowded: PitchMarker[] = [
  { ...base, key: 'lb', kind: 'PLAYER', code: 'LB', name: 'Иван Петров', number: 7, captain: true },
  { ...base, key: 'me', kind: 'PLAYER', code: 'CM', name: 'Мария Колева', isYou: true, number: 8 },
  { ...base, key: 'rw', kind: 'OPEN', code: 'RW', requests: 3 },
  { ...base, key: 'lw', kind: 'OPEN', code: 'LW', askedByYou: true },
];

describe('LineupPitch (#750)', () => {
  it('names each place for a screen reader and taps only free and taken ones it is given', () => {
    const tapped: string[] = [];
    render(withIntl(<LineupPitch markers={markers} size={5} onTap={(m) => tapped.push(m.key)} />));
    expect(
      screen.getByRole('button', { name: 'Георги – Вратар, Георги Иванов' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'НАП – Нападател, свободно' })).toBeInTheDocument();
    // Taken, the player hidden: «заето», and the position on the marker.
    const hidden = screen.getByRole('button', { name: 'ЦЗ – Защитник, заето' });
    expect(hidden).toHaveTextContent('ЦЗ');
    expect(hidden).not.toHaveTextContent('?');
    fireEvent.click(screen.getByRole('button', { name: 'НАП – Нападател, свободно' }));
    expect(tapped).toEqual(['st']);
  });

  it('names each marker starting with the caption it shows (WCAG 2.5.3, #727)', async () => {
    const { container } = render(
      withIntl(<LineupPitch markers={[...markers, ...crowded]} size={11} onTap={() => {}} />),
    );
    const names = screen.getAllByRole('button').map((b) => {
      // No aria-label: the content names it, so the rule cannot drift from it.
      expect(b).not.toHaveAttribute('aria-label');
      return b;
    });
    expect(names).toHaveLength(7);
    // The circle (initial, number, «К», asks, ✋) is drawing; the caption leads.
    expect(
      screen.getByRole('button', { name: 'Иван – Защитник, Иван Петров' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Вие – Полузащитник, Мария Колева' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ДК – Нападател, свободно' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'ЛК – Нападател, свободно, поискахте го' }),
    ).toBeInTheDocument();
    expect(await labelInNameViolations(container)).toEqual([]);
  });

  it('draws plain markers without onTap', () => {
    render(withIntl(<LineupPitch markers={markers} size={5} />));
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('img', { name: 'Нападател, свободно' })).toBeInTheDocument();
  });
});
