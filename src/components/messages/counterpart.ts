import type { ConversationSummaryDto } from '@/app/api/v1/_lib/messaging';

type Counterpart = ConversationSummaryDto['counterpart'];

/**
 * What a conversation is called (#375, #376, #751): the club's name, the
 * other player's (or «Изтрит потребител»), «Игра в {venue}» for a game chat,
 * or the team's name for a team chat. The words come from the caller, which
 * asks its catalogue for them by name.
 */
export function counterpartName(
  c: Counterpart,
  words: { unnamed: string; deletedUser: string; game: (venue: string) => string },
): string {
  if (c.kind === 'club') return c.name;
  if (c.kind === 'game') return words.game(c.venueName);
  if (c.kind === 'team') return c.name;
  return c.deleted ? words.deletedUser : (c.name ?? words.unnamed);
}

/** A player's picture; a club and a game chat show initials. */
export function counterpartAvatar(c: Counterpart): string | null {
  return c.kind === 'player' ? c.avatarUrl : null;
}
