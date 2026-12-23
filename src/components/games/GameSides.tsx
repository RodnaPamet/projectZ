'use client';

import { Ellipsis } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import type { OpenGameDto } from '@/app/api/v1/_lib/open-play-dto';
import { Button } from '@/components/ui/button';
import { InitialsAvatar } from '@/components/ui/initials-avatar';
import { InlineNotice } from '@/components/ui/inline-notice';
import { Popover } from '@/components/ui/popover';
import { Caption } from '@/components/ui/typography';
import { V1 } from '@/lib/data/keys';
import { useV1Mutation } from '@/lib/data/use-v1-mutation';
import { GAME_SIDES, otherSide, type GameSide } from '@/lib/open-play/sides';

import { openPlayErrorKey, type OpenPlayErrorKey } from './game-copy';

type GamePlayer = NonNullable<OpenGameDto['players']>[number];

/**
 * The two halves of a game with sides (#796, owner 2026-12-23), for the
 * people who see its players (the booker, the players, whoever asked):
 * «Отбор А» and «Отбор Б», who is on each, and the free places.
 *
 *   a player on it     «Смени страната» under their own half, while the other
 *                      half has room (the booker too, for their own seat)
 *   the booker         a small menu on everybody else: «Премести в отбор Б»
 *
 * Nothing for a game with no sides, or a viewer who sees counts only. The
 * server checks the room again (`SIDE_FULL`), so a stale card only says no.
 */
export function GameSides({
  game,
  onChanged,
}: {
  game: OpenGameDto;
  onChanged?: (game: OpenGameDto) => void;
}) {
  const t = useTranslations('games.sides');
  const tGames = useTranslations('games');
  const [error, setError] = useState<OpenPlayErrorKey | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);

  const move = useV1Mutation<{ side: GameSide; participantId: string | null }, OpenGameDto>({
    url: () => V1.gameSide(game.id),
    method: 'PUT',
    body: ({ side, participantId }) => ({ side, ...(participantId ? { participantId } : {}) }),
  });

  const sides = game.sides;
  const players = game.players;
  if (!sides || !players) return null;

  const letter = (side: GameSide) => t(side === 'A' ? 'letterA' : 'letterB');
  const nameOf = (p: GamePlayer) => (p.isYou ? t('you') : (p.firstName ?? t('unnamed')));
  const isBooker = !!game.viewer?.isBooker;
  const me = players.find((p) => p.isYou && p.side !== null) ?? null;

  async function moveTo(side: GameSide, participantId: string | null) {
    setError(null);
    setMenuFor(null);
    try {
      const next = await move.trigger({ side, participantId });
      if (next) onChanged?.(next);
    } catch (e) {
      setError(openPlayErrorKey(e));
    }
  }

  return (
    <section className="gap-tight flex flex-col" aria-label={t('heading')} data-testid="game-sides">
      <div className="grid grid-cols-2 gap-3">
        {GAME_SIDES.map((side) => {
          const half = sides[side];
          const on = players.filter((p) => p.side === side);
          const other = otherSide(side);
          return (
            <div
              key={side}
              className="border-border-subtle gap-tight flex min-w-0 flex-col rounded-lg border p-2"
              data-testid="game-side"
              data-side={side}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-content-emphasis text-sm font-medium">
                  {t('name', { letter: letter(side) })}
                </span>
                <Caption>
                  {t('count', { taken: half.taken, limit: half.taken + half.free })}
                </Caption>
              </div>
              <ul className="gap-tight flex flex-col">
                {on.map((p, i) => {
                  const key = p.participantId ?? 'booker';
                  // The booker moves anybody but themselves from here; their
                  // own seat has «Смени страната», as everybody's has.
                  const movable = isBooker && !p.isYou;
                  return (
                    <li
                      key={`${key}-${i}`}
                      className="flex min-w-0 items-center gap-2"
                      data-testid="game-side-player"
                      data-you={p.isYou || undefined}
                      data-participant-id={p.participantId ?? undefined}
                    >
                      <InitialsAvatar value={nameOf(p)} imageUrl={p.avatarUrl} size="sm" />
                      <span className="text-content-default min-w-0 flex-1 truncate text-sm">
                        {nameOf(p)}
                      </span>
                      {movable ? (
                        <Popover
                          openPopover={menuFor === key}
                          setOpenPopover={(open) => setMenuFor(open ? key : null)}
                          contentLabel={t('menu', { name: nameOf(p) })}
                          align="end"
                          content={
                            <Popover.Menu>
                              <Popover.Item
                                disabled={sides[other].free <= 0 || move.isMutating}
                                onClick={() => void moveTo(other, p.participantId)}
                                data-testid="game-side-move"
                              >
                                {sides[other].free > 0
                                  ? t('moveTo', { letter: letter(other) })
                                  : t('moveFull', { letter: letter(other) })}
                              </Popover.Item>
                            </Popover.Menu>
                          }
                        >
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            aria-label={t('menu', { name: nameOf(p) })}
                            data-testid="game-side-menu"
                          >
                            <Ellipsis className="size-4" aria-hidden="true" />
                          </Button>
                        </Popover>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              {half.free > 0 ? <Caption>{t('free', { count: half.free })}</Caption> : null}
            </div>
          );
        })}
      </div>

      {me?.side ? (
        sides[otherSide(me.side)].free > 0 ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="self-start"
            loading={move.isMutating}
            onClick={() => void moveTo(otherSide(me.side!), me.participantId)}
            data-testid="game-side-switch"
          >
            {t('switch')}
          </Button>
        ) : (
          <Caption>{t('switchFull')}</Caption>
        )
      ) : null}

      {error ? (
        <InlineNotice variant="error" data-testid="game-side-error">
          {tGames(`error.${error}`)}
        </InlineNotice>
      ) : null}
    </section>
  );
}
