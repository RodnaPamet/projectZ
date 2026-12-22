'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';

import type { TeamSummary, TeamView } from '@/app-layer/usecases/teams';
import { PROFILE_ROW, ProfileSection } from '@/components/profile/ProfileSection';
import { Button } from '@/components/ui/button';
import { InlineNotice } from '@/components/ui/inline-notice';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ToggleGroup } from '@/components/ui/toggle-group';
import { Caption } from '@/components/ui/typography';
import { KEYS, V1 } from '@/lib/data/keys';
import { useV1Mutation } from '@/lib/data/use-v1-mutation';
import { useV1SWR } from '@/lib/data/use-v1-swr';

import { inkOn } from '../lineup/pitch-marker';
import { teamErrorKey, type TeamErrorKey } from './team-error';

/**
 * «Отбори» on /me/profile/settings (#751, the phone's chip in Профил): the teams the
 * person saved, then the ones they play in, and «Нов отбор» (a name and a
 * size), which opens the new team's page.
 */
export function TeamsSection() {
  const t = useTranslations('teams');
  const tLineup = useTranslations('lineup');
  const router = useRouter();
  const ids = useId();
  const { data, error } = useV1SWR<{ items: TeamSummary[] }>(KEYS.myTeams());
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [size, setSize] = useState('5');
  const [problem, setProblem] = useState<TeamErrorKey | null>(null);

  const create = useV1Mutation<{ name: string; format: number }, TeamView>({
    url: () => V1.teams(),
    body: (b) => b,
  });

  async function submit() {
    setProblem(null);
    try {
      const team = await create.trigger({ name: name.trim(), format: Number(size) });
      if (team) router.push(`/me/teams/${encodeURIComponent(team.id)}`);
    } catch (e) {
      setProblem(teamErrorKey(e));
    }
  }

  const items = data?.items ?? [];
  return (
    <ProfileSection title={t('title')} testId="profile-teams">
      {/* Where a team's page sends its owner back to (`#teams`), as «Кръг» has `#circle`. */}
      <div id="teams" className="scroll-mt-24" />
      {error && !data ? (
        <div className={PROFILE_ROW}>
          <span className="text-content-muted text-sm">{t('failed')}</span>
        </div>
      ) : null}
      {data && items.length === 0 ? (
        <div className="px-4 py-3">
          <Caption>{t('hint')}</Caption>
        </div>
      ) : null}
      {items.map((team) => (
        <Link
          key={team.id}
          href={`/me/teams/${encodeURIComponent(team.id)}`}
          className={`${PROFILE_ROW} hover:bg-bg-muted`}
          data-testid="team-row"
        >
          <span className="flex min-w-0 items-center gap-3">
            <span
              className="flex size-8 shrink-0 items-center justify-center rounded-full border border-white/60 text-xs font-black"
              style={{ backgroundColor: team.kit, color: inkOn(team.kit) }}
              aria-hidden="true"
            >
              {team.name.slice(0, 1).toUpperCase()}
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="text-content-default truncate text-sm">{team.name}</span>
              <Caption>{t('summary', { size: team.format, count: team.players })}</Caption>
            </span>
          </span>
          {team.mine ? <Caption>{t('mine')}</Caption> : null}
        </Link>
      ))}
      {creating ? (
        <form
          className="gap-default grid px-4 py-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          data-testid="team-new-form"
        >
          <Caption>{t('newHint')}</Caption>
          <div className="gap-tight grid">
            <Label htmlFor={`${ids}-name`}>{t('name')}</Label>
            <Input
              id={`${ids}-name`}
              value={name}
              maxLength={40}
              onChange={(e) => setName(e.target.value)}
              data-testid="team-new-name"
            />
          </div>
          <ToggleGroup
            ariaLabel={t('size')}
            options={['5', '8', '11'].map((n) => ({
              value: n,
              label: tLineup('size.option', { size: Number(n) }),
            }))}
            selected={size}
            selectAction={setSize}
          />
          {problem ? <InlineNotice variant="error">{t(`error.${problem}`)}</InlineNotice> : null}
          <div className="flex gap-2">
            <Button
              type="submit"
              loading={create.isMutating}
              disabled={!name.trim()}
              text={t('create')}
              data-testid="team-new-submit"
            />
            <Button
              type="button"
              variant="ghost"
              text={t('cancel')}
              onClick={() => setCreating(false)}
            />
          </div>
        </form>
      ) : (
        <div className="px-4 py-3">
          <Button
            type="button"
            variant="secondary"
            text={t('new')}
            onClick={() => setCreating(true)}
            data-testid="team-new"
          />
        </div>
      )}
    </ProfileSection>
  );
}
