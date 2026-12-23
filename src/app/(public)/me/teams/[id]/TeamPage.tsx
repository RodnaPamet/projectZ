'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import type { TeamPlayer, TeamView } from '@/app-layer/usecases/teams';
import { LineupPitch } from '@/components/lineup/LineupPitch';
import type { PitchMarker } from '@/components/lineup/pitch-marker';
import { teamErrorKey, type TeamErrorKey } from '@/components/teams/team-error';
import { teamMarkers } from '@/components/teams/team-markers';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Card } from '@/components/ui/card';
import { Msgs } from '@/components/ui/icons/glyphs/msgs';
import { InitialsAvatar } from '@/components/ui/initials-avatar';
import { InlineNotice } from '@/components/ui/inline-notice';
import { Input } from '@/components/ui/input';
import { ToggleGroup } from '@/components/ui/toggle-group';
import { Caption, Heading } from '@/components/ui/typography';
import { KEYS, V1 } from '@/lib/data/keys';
import { useV1Mutation } from '@/lib/data/use-v1-mutation';
import { useV1SWR } from '@/lib/data/use-v1-swr';
import { conversationPath } from '@/lib/messaging/paths';

const ConfirmDialog = dynamic(() =>
  import('@/components/ui/confirm-dialog').then((m) => m.ConfirmDialog),
);
const TeamPlayerDialog = dynamic(() =>
  import('./TeamPlayerDialog').then((m) => m.TeamPlayerDialog),
);
const TeamAddDialog = dynamic(() => import('./TeamAddDialog').then((m) => m.TeamAddDialog));

/**
 * One saved team on the web (#751, owner 2026-12-10), as the phone shows it:
 * its half of the pitch with the formation's positions, the bench and the
 * team chat. Its owner sets the size, the formation and the kit, adds players
 * to a «?» or the bench, and opens a player for the number, the captain, a
 * move, the bench or off the team; a player in it may leave.
 */
export function TeamPage({ seed }: { seed: TeamView }) {
  const t = useTranslations('teams');
  const tLineup = useTranslations('lineup');
  const router = useRouter();
  const key = KEYS.team(seed.id);
  const { data, mutate } = useV1SWR<TeamView>(key, { fallbackData: seed });
  const team = data ?? seed;
  const [editing, setEditing] = useState<TeamPlayer | null>(null);
  const [adding, setAdding] = useState<{ index: number | null; code: string | null } | null>(null);
  const [moving, setMoving] = useState<TeamPlayer | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [newName, setNewName] = useState(team.name);
  const [confirm, setConfirm] = useState<'delete' | 'leave' | null>(null);
  const [problem, setProblem] = useState<TeamErrorKey | null>(null);

  const patchTeam = useV1Mutation<Record<string, unknown>, TeamView>({
    url: () => V1.team(team.id),
    method: 'PATCH',
    body: (b) => b,
  });
  const addPlayer = useV1Mutation<Record<string, unknown>, TeamView>({
    url: () => V1.teamPlayers(team.id),
    body: (b) => b,
  });
  const changePlayer = useV1Mutation<{ memberId: string; body: Record<string, unknown> }, TeamView>(
    {
      url: ({ memberId }) => V1.teamPlayer(team.id, memberId),
      method: 'PATCH',
      body: ({ body }) => body,
    },
  );
  const removePlayer = useV1Mutation<string, TeamView>({
    url: (memberId) => V1.teamPlayer(team.id, memberId),
    method: 'DELETE',
  });
  const deleteTeam = useV1Mutation<void>({ url: () => V1.team(team.id), method: 'DELETE' });
  const leaveTeam = useV1Mutation<void>({ url: () => V1.leaveTeam(team.id) });

  async function run(call: () => Promise<TeamView | undefined>) {
    setProblem(null);
    try {
      const next = await call();
      if (next) void mutate(next, { revalidate: false });
    } catch (e) {
      setProblem(teamErrorKey(e));
      void mutate();
    }
  }
  const change = (memberId: string, body: Record<string, unknown>) =>
    void run(() => changePlayer.trigger({ memberId, body }));

  async function gone(call: () => Promise<unknown>) {
    setProblem(null);
    try {
      await call();
      router.push('/me/profile/settings#teams');
    } catch (e) {
      setProblem(teamErrorKey(e));
    }
  }

  /** A player dragged onto another position; whoever stood there swaps. */
  function dropped(dragged: PitchMarker, onto: PitchMarker) {
    setMoving(null);
    const memberId = team.positions[Number(dragged.key)]?.memberId;
    if (memberId) change(memberId, { index: Number(onto.key) });
  }

  function tapped(m: PitchMarker) {
    const index = Number(m.key);
    const standing = team.positions[index]?.memberId ?? null;
    if (moving) {
      setMoving(null);
      if (moving.memberId !== standing) change(moving.memberId, { index });
      return;
    }
    const player = team.players.find((p) => p.memberId === standing);
    if (player) setEditing(player);
    else setAdding({ index, code: m.code });
  }

  const bench = team.players.filter((p) => p.index === null);
  return (
    <main
      className="gap-section mx-auto flex w-full max-w-2xl flex-col py-6"
      data-testid="team-page"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        {renaming ? (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setRenaming(false);
              if (newName.trim() && newName.trim() !== team.name)
                void run(() => patchTeam.trigger({ name: newName.trim() }));
            }}
          >
            <Input
              value={newName}
              maxLength={40}
              onChange={(e) => setNewName(e.target.value)}
              aria-label={t('name')}
            />
            <Button type="submit" text={t('save')} />
          </form>
        ) : (
          <Heading level={1}>{team.name}</Heading>
        )}
        {team.canEdit ? (
          <span className="flex gap-2">
            <Button
              type="button"
              variant="ghost"
              text={t('rename')}
              onClick={() => setRenaming((v) => !v)}
            />
            <Button
              type="button"
              variant="ghost"
              text={t('delete')}
              onClick={() => setConfirm('delete')}
            />
          </span>
        ) : (
          <Caption>{t('owner', { name: team.owner.name ?? '' })}</Caption>
        )}
      </div>

      {team.canEdit ? (
        <Card
          elevation="flat"
          className="gap-default flex flex-wrap items-center"
          data-testid="team-controls"
        >
          <ToggleGroup
            ariaLabel={t('size')}
            options={['5', '8', '11'].map((n) => ({
              value: n,
              label: tLineup('size.option', { size: Number(n) }),
            }))}
            selected={String(team.format)}
            selectAction={(v) => void run(() => patchTeam.trigger({ format: Number(v) }))}
          />
          <ToggleGroup
            ariaLabel={t('formation')}
            options={(team.formations[team.format] ?? []).map((f) => ({ value: f, label: f }))}
            selected={team.formation}
            selectAction={(f) => void run(() => patchTeam.trigger({ formation: f }))}
          />
          <input
            type="color"
            aria-label={t('kit')}
            value={team.kit}
            onChange={(e) => void run(() => patchTeam.trigger({ kit: e.target.value }))}
            className="size-8 cursor-pointer rounded-full border-0 bg-transparent"
          />
        </Card>
      ) : null}

      {moving ? (
        <InlineNotice variant="info">
          <span className="flex flex-wrap items-center gap-2">
            {tLineup('moving', { name: moving.name ?? '' })}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              text={tLineup('cancelMove')}
              onClick={() => setMoving(null)}
            />
          </span>
        </InlineNotice>
      ) : null}
      {problem ? <InlineNotice variant="error">{t(`error.${problem}`)}</InlineNotice> : null}

      <LineupPitch
        markers={teamMarkers(team)}
        size={team.format}
        half
        selected={moving?.index !== null && moving ? String(moving.index) : null}
        onTap={team.canEdit ? tapped : undefined}
        onDrop={team.canEdit ? dropped : undefined}
        className="mx-auto max-w-lg"
      />
      {team.canEdit ? <Caption className="text-center">{tLineup('dragHint')}</Caption> : null}

      <section className="gap-tight flex flex-col" aria-labelledby="team-bench">
        <Heading level={2} tone="muted" className="text-sm" id="team-bench">
          {t('bench')}
        </Heading>
        <Card elevation="flat" density="none">
          <ul className="divide-border-subtle divide-y">
            {bench.length === 0 ? (
              <li className="px-4 py-3">
                <Caption>{t('benchEmpty')}</Caption>
              </li>
            ) : null}
            {bench.map((p) => (
              <li key={p.memberId}>
                <button
                  type="button"
                  disabled={!team.canEdit}
                  onClick={() => setEditing(p)}
                  className="hover:bg-bg-muted flex w-full items-center gap-3 px-4 py-3 text-left disabled:hover:bg-transparent"
                  data-testid="team-bench-row"
                >
                  <InitialsAvatar value={p.name ?? '?'} imageUrl={p.avatarUrl} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-content-default truncate text-sm">
                      {p.isYou ? tLineup('you') : p.name}
                    </span>
                    {p.typed ? <Caption>{t('notOnPlayerz')}</Caption> : null}
                  </span>
                  {p.number !== null ? <Caption>{p.number}</Caption> : null}
                </button>
              </li>
            ))}
          </ul>
        </Card>
        {team.canEdit ? (
          <Button
            type="button"
            variant="secondary"
            className="self-start"
            text={t('add')}
            onClick={() => setAdding({ index: null, code: null })}
            data-testid="team-add"
          />
        ) : null}
      </section>

      {team.chatId ? (
        <Link
          href={conversationPath({ kind: 'me' }, team.chatId)}
          className={`${buttonVariants({ variant: 'primary' })} self-start`}
          data-testid="team-chat"
        >
          <Msgs className="size-4" aria-hidden="true" />
          {t('chat')}
        </Link>
      ) : (
        <Caption>{t('chatLater')}</Caption>
      )}
      {!team.canEdit ? (
        <Button
          type="button"
          variant="ghost"
          className="self-start"
          text={t('leave')}
          onClick={() => setConfirm('leave')}
        />
      ) : null}

      {editing ? (
        <TeamPlayerDialog
          player={editing}
          open
          setOpen={(v) => {
            if (!v) setEditing(null);
          }}
          busy={changePlayer.isMutating}
          onSave={(c) => {
            if (Object.keys(c).length > 0) change(editing.memberId, c);
          }}
          onMove={() => setMoving(editing)}
          onBench={() => change(editing.memberId, { bench: true })}
          onRemove={() => void run(() => removePlayer.trigger(editing.memberId))}
        />
      ) : null}
      {adding ? (
        <TeamAddDialog
          inTeam={new Set(team.players.flatMap((p) => (p.userId ? [p.userId] : [])))}
          position={adding.code ? tLineup(`position.long.${adding.code}` as never) : null}
          open
          setOpen={(v) => {
            if (!v) setAdding(null);
          }}
          onAdd={(who) =>
            void run(() =>
              addPlayer.trigger({
                ...who,
                ...(adding.index !== null ? { index: adding.index } : {}),
              }),
            )
          }
        />
      ) : null}
      {confirm ? (
        <ConfirmDialog
          showModal
          setShowModal={(v) => {
            if (!v) setConfirm(null);
          }}
          title={confirm === 'delete' ? t('deleteConfirm') : t('leaveConfirm')}
          description={confirm === 'delete' ? t('deleteHint') : ''}
          confirmLabel={confirm === 'delete' ? t('delete') : t('leave')}
          cancelLabel={t('cancel')}
          onConfirm={() =>
            void gone(() => (confirm === 'delete' ? deleteTeam.trigger() : leaveTeam.trigger()))
          }
        />
      ) : null}
    </main>
  );
}
