import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { getTeam } from '@/app-layer/usecases/teams';
import { teamCrumbs } from '@/components/layout/crumbs';
import { PageBreadcrumbs } from '@/components/layout/PageBreadcrumbs';
import { playerChrome } from '@/components/layout/player-chrome';
import { requireSignedIn } from '@/lib/auth/page-context';
import { ViewerScope } from '@/lib/data/provider';

import { TeamPage } from './TeamPage';

export async function generateMetadata() {
  const t = await getTranslations('teams');
  return { title: t('title') };
}

/**
 * /me/teams/{id}: one saved team (#751), for its owner or a player in it —
 * the API's answer, read through the same use case. Anybody else gets the 404.
 */
export default async function TeamRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await requireSignedIn();
  if (!userId) redirect(`/login?next=${encodeURIComponent(`/me/teams/${id}`)}`);
  const { kind, landing } = await playerChrome();
  if (kind === 'club' && landing) redirect(landing.href);

  const [team, tNav] = await Promise.all([getTeam(userId, id), getTranslations('common.nav')]);
  if (!team) notFound();

  return (
    <div className="bg-bg-page text-content-default safe-area-x flex flex-1 flex-col">
      <PageBreadcrumbs items={teamCrumbs(tNav, team.name)} className="hidden" />
      <ViewerScope viewerId={userId}>
        <TeamPage seed={team} />
      </ViewerScope>
    </div>
  );
}
