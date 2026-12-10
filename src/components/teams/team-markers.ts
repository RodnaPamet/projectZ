import type { TeamView } from '@/app-layer/usecases/teams';
import type { PitchMarker } from '@/components/lineup/pitch-marker';

/** A saved team's positions as pitch markers (#751): whoever stands there, or «?». */
export function teamMarkers(team: TeamView): PitchMarker[] {
  return team.positions.map((p) => {
    const player = team.players.find((x) => x.memberId === p.memberId) ?? null;
    return {
      key: String(p.index),
      kind: player ? 'PLAYER' : 'OPEN',
      code: p.code,
      x: p.x,
      y: p.y,
      kit: team.kit,
      number: player?.number ?? null,
      captain: player?.captain ?? false,
      name: player?.name ?? null,
      avatarUrl: player?.avatarUrl ?? null,
      isYou: player?.isYou ?? false,
      askedByYou: false,
      requests: null,
    };
  });
}
