'use client';

import type { BookingGameDto, OpenGameDto } from '@/app/api/v1/_lib/open-play-dto';
import { GameSides } from '@/components/games/GameSides';
import { Card } from '@/components/ui/card';
import { KEYS, keysUnder } from '@/lib/data/keys';
import { useV1SWR } from '@/lib/data/use-v1-swr';

/**
 * The two halves of the booking's game (#796), on the booking's page: where
 * the booker balances the teams once the game has stopped being listed in
 * Игри, and where a player switches theirs. Read from the game's own card
 * (`GET /games/{id}`), which carries the halves and who is on each; nothing
 * until it has loaded, and nothing for a game with no sides.
 *
 * Whether there is a game with sides comes from the booking's game read, the
 * one `BookingGame` keeps fresh (the same key, so one request): the card
 * shows up as soon as the booker starts looking for players, or the game
 * grows to four, without a reload. A move re-reads the booking's own reads
 * too: its football lineup (#750) moves with it.
 */
export function BookingSides({ bookingId, seed }: { bookingId: string; seed: BookingGameDto }) {
  const { data: booking } = useV1SWR<BookingGameDto>(KEYS.meBookingGame(bookingId), {
    fallbackData: seed,
  });
  const g = (booking ?? seed).game;
  const key = g?.hasSides ? KEYS.game(g.id) : null;
  const { data, mutate } = useV1SWR<OpenGameDto>(key);
  if (!key || !data?.sides || !data.players) return null;
  return (
    <Card elevation="flat" className="gap-default flex flex-col" data-testid="booking-sides">
      <GameSides
        game={data}
        onChanged={(next) => void mutate(next, { revalidate: false })}
        related={keysUnder(KEYS.meBooking(bookingId))}
      />
    </Card>
  );
}
