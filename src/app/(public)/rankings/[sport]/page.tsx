import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { NATIONAL_MIN_RESULTS, nationalRanking } from '@/app-layer/usecases/national-ranking';
import { toNationalRankingDto } from '@/app/api/v1/_lib/ranking-dto';
import { rankingCrumbs } from '@/components/layout/crumbs';
import { PageBreadcrumbs } from '@/components/layout/PageBreadcrumbs';
import { chromeIdentity } from '@/components/layout/player-chrome-data';
import { NationalRanking } from '@/components/ranking/NationalRanking';
import { Caption, Heading } from '@/components/ui/typography';
import { ViewerScope } from '@/lib/data/provider';
import { readModules } from '@/lib/modules';
import { isSportKey } from '@/lib/sports/registry';

export async function generateMetadata({ params }: { params: Promise<{ sport: string }> }) {
  const { sport } = await params;
  if (!readModules().ranking || !isSportKey(sport)) return { robots: { index: false } };
  const [t, tSports] = await Promise.all([getTranslations('rankings'), getTranslations('sports')]);
  // The names are for signed-in players (decision 49): nothing here to index.
  return { title: t('metaTitle', { sport: tSports(sport) }), robots: { index: false } };
}

/**
 * /rankings/{sport} (#795): the sport's national ranking, linked from the
 * player's place on their stats home («12-и в България · тенис»). Page one
 * is read on the server through the route's use case and mapper
 * (`GET /rankings/{sport}`), so the first paint is the list; `NationalRanking`
 * then pages it under that endpoint's key.
 *
 * A signed-out visitor sees the title and a sign-in prompt, as a club's
 * leaderboard shows one (decision 49). A 404 while the ranking module is off,
 * and for a sport this server does not know.
 */
export default async function RankingPage({ params }: { params: Promise<{ sport: string }> }) {
  const { sport } = await params;
  if (!readModules().ranking || !isSportKey(sport)) notFound();
  const [me, t, tSports, tNav] = await Promise.all([
    chromeIdentity(),
    getTranslations('rankings'),
    getTranslations('sports'),
    getTranslations('common.nav'),
  ]);
  const viewerId = me?.userId ?? null;
  const seed = viewerId
    ? toNationalRankingDto(await nationalRanking(sport, viewerId), viewerId)
    : null;
  const sportName = tSports(sport);

  const view = (
    <NationalRanking
      sport={sport}
      seed={seed}
      loginHref={`/login?next=${encodeURIComponent(`/rankings/${sport}`)}`}
    />
  );
  return (
    <div className="bg-bg-page text-content-default safe-area-x">
      <div className="gap-section in-shell:p-0 mx-auto flex max-w-2xl flex-col px-6 py-10">
        {me ? (
          <PageBreadcrumbs
            items={rankingCrumbs(tNav, t('metaTitle', { sport: sportName }))}
            className="hidden"
          />
        ) : null}
        <div>
          <Heading level={1}>{t('title')}</Heading>
          <p className="text-content-emphasis font-semibold">{sportName}</p>
          <Caption>{t('subtitle', { count: NATIONAL_MIN_RESULTS })}</Caption>
        </div>
        {viewerId ? <ViewerScope viewerId={viewerId}>{view}</ViewerScope> : view}
      </div>
    </div>
  );
}
