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

/**
 * A player's picture; a club's logo, and for a game chat the logo of the club
 * it is played at (#668). A team chat, and anything without one, shows
 * initials.
 */
export function counterpartAvatar(c: Counterpart): string | null {
  if (c.kind === 'player') return c.avatarUrl;
  if (c.kind === 'club' || c.kind === 'game') return c.logoUrl ?? null;
  return null;
}
