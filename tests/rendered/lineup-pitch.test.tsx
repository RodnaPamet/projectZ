import { fireEvent, render, screen } from '@testing-library/react';

import { LineupPitch } from '@/components/lineup/LineupPitch';
import type { PitchMarker } from '@/components/lineup/pitch-marker';

import { withIntl } from '../helpers/intl';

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

describe('LineupPitch (#750)', () => {
  it('names each place for a screen reader and taps only free and taken ones it is given', () => {
    const tapped: string[] = [];
    render(withIntl(<LineupPitch markers={markers} size={5} onTap={(m) => tapped.push(m.key)} />));
    expect(screen.getByRole('button', { name: 'Вратар, Георги Иванов' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Нападател, свободно' })).toBeInTheDocument();
    // Taken, the player hidden: «заето», and the position on the marker.
    const hidden = screen.getByRole('button', { name: 'Защитник, заето' });
    expect(hidden).toHaveTextContent('ЦЗ');
    expect(hidden).not.toHaveTextContent('?');
    fireEvent.click(screen.getByRole('button', { name: 'Нападател, свободно' }));
    expect(tapped).toEqual(['st']);
  });

  it('draws plain markers without onTap', () => {
    render(withIntl(<LineupPitch markers={markers} size={5} />));
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('img', { name: 'Нападател, свободно' })).toBeInTheDocument();
  });
});
