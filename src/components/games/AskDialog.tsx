'use client';

import { useNow, useTranslations } from 'next-intl';
import { useId, useState, type Dispatch, type SetStateAction } from 'react';

import type { OpenGameDto } from '@/app/api/v1/_lib/open-play-dto';
import { Button } from '@/components/ui/button';
import { PhoneRequiredNotice } from '@/components/phone/PhoneRequiredNotice';
import { InlineNotice } from '@/components/ui/inline-notice';
import { Label } from '@/components/ui/label';
import { Modal } from '@/components/ui/modal';
import { Caption } from '@/components/ui/typography';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup } from '@/components/ui/toggle-group';
import { V1 } from '@/lib/data/keys';
import { useV1Mutation } from '@/lib/data/use-v1-mutation';
import { OPEN_PLAY_NOTE_MAX } from '@/lib/open-play/limits';
import { GAME_SIDES, type GameSide } from '@/lib/open-play/sides';

import { openPlayErrorKey, type OpenPlayErrorKey } from './game-copy';

/**
 * Asking to join an open game (#376): what the game is, that the booker
 * decides, that payment is at the club, and an optional note to the booker.
 * Every join is a request (owner decision 2026-10-13), so there is no "join"
 * here, only "ask".
 *
 * On a game with sides (#796) the player picks a half, either one with room,
 * the one with more room picked first; a full half cannot be picked. A
 * football ask for a lineup position (#750) is for that position's half, so
 * it asks nothing more.
 */
export function AskDialog({
  game,
  when,
  open,
  setOpen,
  onAsked,
  slot,
}: {
  game: OpenGameDto;
  /** A football game's position picked on its lineup (#750): the ask is for it. */
  slot?: { slotId: string; code: string } | null;
  /** «пт, 17 окт., 19:00», in the venue's zone, as the card shows it. */
  when: { date: string; time: string };
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  onAsked: (game: OpenGameDto) => void;
}) {
  const t = useTranslations('games.ask');
  const tLineup = useTranslations('lineup');
  const tGames = useTranslations('games');
  const ids = useId();
  const [note, setNote] = useState('');
  const now = useNow({ updateInterval: 60_000 });
  const [error, setError] = useState<OpenPlayErrorKey | null>(null);
  const tSides = useTranslations('games.sides');
  const sides = slot ? null : game.sides;
  const [side, setSide] = useState<GameSide | null>(() =>
    sides ? (sides.B.open > sides.A.open ? 'B' : sides.A.open > 0 ? 'A' : null) : null,
  );

  const ask = useV1Mutation<{ note: string }, OpenGameDto>({
    url: () => V1.askToJoinGame(game.id),
    body: ({ note: n }) => ({
      ...(n ? { note: n } : {}),
      ...(slot ? { slotId: slot.slotId } : {}),
      ...(sides && side ? { side } : {}),
    }),
  });

  async function send() {
    setError(null);
    try {
      const updated = await ask.trigger({ note: note.trim() });
      if (updated) onAsked(updated);
      setNote('');
      setOpen(false);
    } catch (e) {
      setError(openPlayErrorKey(e));
    }
  }

  return (
    <Modal showModal={open} setShowModal={setOpen} size="sm" title={t('title')}>
      <Modal.Header
        title={t('title')}
        description={t('description', {
          venue: game.venue.name,
          date: when.date,
          time: when.time,
        })}
      />
      <Modal.Form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <Modal.Body className="gap-section grid content-start" data-testid="ask-dialog">
          {slot ? (
            <InlineNotice variant="info" data-testid="ask-position">
              {tLineup('game.askFor', {
                position: tLineup(`position.long.${slot.code}` as never),
              })}
            </InlineNotice>
          ) : null}
          {sides ? (
            <div className="gap-tight grid" data-testid="ask-sides">
              <Label id={`${ids}-side`}>{tSides('pick')}</Label>
              <ToggleGroup
                ariaLabel={tSides('pick')}
                selected={side}
                selectAction={(v) => setSide(v as GameSide)}
                options={GAME_SIDES.map((s) => {
                  const letter = tSides(s === 'A' ? 'letterA' : 'letterB');
                  // What joining can take: the half's room, within the game's.
                  const free = sides[s].open;
                  return {
                    value: s,
                    id: `ask-side-${s}`,
                    disabled: free <= 0,
                    label:
                      free > 0
                        ? tSides('pickOption', { letter, count: free })
                        : tSides('pickFull', { letter }),
                  };
                })}
              />
              <Caption>{tSides('pickHint')}</Caption>
            </div>
          ) : null}
          <div className="gap-tight grid">
            <Label htmlFor={`${ids}-note`}>{t('noteLabel')}</Label>
            <Textarea
              id={`${ids}-note`}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              maxLength={OPEN_PLAY_NOTE_MAX}
              placeholder={t('notePlaceholder')}
              data-testid="ask-note"
            />
            <Caption>{t('noteHint', { max: OPEN_PLAY_NOTE_MAX })}</Caption>
          </div>
          {/* Past the club's cutoff a player who is accepted cannot leave
              (owner 2026-12-09): said before they ask, not after. */}
          {new Date(game.cutoffAt).getTime() < now.getTime() ? (
            <InlineNotice variant="warning" data-testid="ask-late">
              {t('late')}
            </InlineNotice>
          ) : null}
          {error === 'PHONE_REQUIRED' ? (
            <PhoneRequiredNotice />
          ) : error ? (
            <InlineNotice variant="error" data-testid="ask-error">
              {tGames(`error.${error}`)}
            </InlineNotice>
          ) : null}
        </Modal.Body>
        <Modal.Actions>
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
            {t('cancel')}
          </Button>
          <Button type="submit" loading={ask.isMutating} data-testid="ask-submit">
            {t('submit')}
          </Button>
        </Modal.Actions>
      </Modal.Form>
    </Modal>
  );
}
