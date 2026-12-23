'use client';

import type { OpenGameDto } from '@/app/api/v1/_lib/open-play-dto';
import { GameSides } from '@/components/games/GameSides';
import { Card } from '@/components/ui/card';
import { KEYS } from '@/lib/data/keys';
import { useV1SWR } from '@/lib/data/use-v1-swr';

/**
 * The two halves of the booking's game (#796), on the booking's page: where
 * the booker balances the teams once the game has stopped being listed in
 * Игри, and where a player switches theirs. Read from the game's own card
 * (`GET /games/{id}`), which carries the halves and who is on each; nothing
 * until it has loaded, and nothing for a game with no sides.
 */
export function BookingSides({ gameId }: { gameId: string }) {
  const key = KEYS.game(gameId);
  const { data, mutate } = useV1SWR<OpenGameDto>(key);
  if (!data?.sides || !data.players) return null;
  return (
    <Card elevation="flat" className="gap-default flex flex-col" data-testid="booking-sides">
      <GameSides game={data} onChanged={(next) => void mutate(next, { revalidate: false })} />
    </Card>
  );
}
