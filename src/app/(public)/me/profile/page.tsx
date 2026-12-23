import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { getMe } from '@/app-layer/usecases/me';
import { myMatches, myStats } from '@/app-layer/usecases/my-stats';
import { toMyMatchDto, toMyStatsDto, toSkillSurveyDto } from '@/app/api/v1/_lib/stats-dto';
import { profileCrumbs } from '@/components/layout/crumbs';
import { PROFILE_SETTINGS_HREF } from '@/components/layout/nav-items';
import { PageBreadcrumbs } from '@/components/layout/PageBreadcrumbs';
import { playerChrome } from '@/components/layout/player-chrome';
import { playsAsPlayer } from '@/lib/auth/account-kind';
import { requireSignedIn } from '@/lib/auth/page-context';
import { COACH_PROFILE_HREF } from '@/lib/coaches/hrefs';
import { ViewerScope } from '@/lib/data/provider';
import { readModules } from '@/lib/modules';
import { SURVEY_SPORTS } from '@/lib/ratings/skill-survey';
import { isSportKey } from '@/lib/sports/registry';

import { StatsHome } from './StatsHome';
import { statsTabFrom } from './tabs';

export async function generateMetadata() {
  const t = await getTranslations('profile');
  return { title: t('metaTitle') };
}

/**
 * `/me/profile`: the Профил tab's page, for every signed-in account.
 *
 * ═══ A PLAYER'S STATS HOME (#690, owner 2026-12-22: "same as the phone") ═══
 *
 * For a player or a coach (`playsAsPlayer`), «Прогрес» | «Мачове» led by the
 * sport's banner (`StatsHome`), with the account's settings behind the gear
 * at `/me/profile/settings`. A coach too: "a coach account can do
 * everything a player can, plus teach" (#377, owner 2026-10-14), and the
 * phone's Профил is theirs as well; their «Профил на треньор» is one tap
 * from here, beside the gear, as it was one tap from the old page.
 *
 * A club account plays nothing and has no statistics: its Профил is the
 * settings, as before, and so is the Профил of an account that has not
 * chosen what it is; both are sent there. Sent, not rendered here: a page
 * that could render either would ship both to every player (the settings'
 * client code is most of a route's budget).
 *
 * The open tab is read on the server through the use cases and mappers of
 * `GET /me/stats`, `GET /me/matches` and `GET /skill-survey`, so the first
 * paint is the figures; `StatsHome` then keeps them under those endpoints'
 * keys. `?sport=` is the sport asked for: one this server does not know is
 * dropped, not refused, as /venues drops a hand-edited filter.
 *
 * ═══ OLD ADDRESSES ═══
 *
 * Google Calendar's consent (owner 2026-11-14) came back here with
 * `?googleCalendar=`; one that was under way when this page changed still
 * does, and is sent on to the settings, where its row is. Anchors are the
 * browser's own and never reach the server: `StatsHome` forwards those.
 */
export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{
    googleCalendar?: string | string[];
    tab?: string | string[];
    sport?: string | string[];
  }>;
}) {
  const userId = await requireSignedIn();
  if (!userId) redirect('/login?next=/me/profile');

  const params = await searchParams;
  const calendarResult = typeof params.googleCalendar === 'string' ? params.googleCalendar : null;
  const [{ me }, mine, tNav] = await Promise.all([
    playerChrome(),
    getMe(userId),
    getTranslations('common.nav'),
  ]);
  if (!me || !mine) redirect('/login?next=/me/profile');

  // A club account, or one not yet decided, has no statistics: its Профил is
  // the settings, as it was. So is a consent from Google coming back here
  // from before this page changed: the calendar's row is there.
  if (!playsAsPlayer(mine.accountKind) || calendarResult !== null) {
    redirect(
      calendarResult === null
        ? PROFILE_SETTINGS_HREF
        : `${PROFILE_SETTINGS_HREF}?googleCalendar=${encodeURIComponent(calendarResult)}`,
    );
  }

  const tab = statsTabFrom(params.tab);
  const asked = typeof params.sport === 'string' && isSportKey(params.sport) ? params.sport : null;
  const stats = await myStats(userId, asked);
  // The sport on show: the one asked for, else the server's choice.
  const shown = asked ?? stats.sport;
  const matches =
    tab === 'matches' && shown
      ? // No cursor and no limit: the endpoint's own defaults, so the seed is
        // exactly what «Мачове»'s first key, `/api/v1/me/matches?sport=`, answers.
        await myMatches(userId, shown)
      : null;

  return (
    <ViewerScope viewerId={userId}>
      {/* One crumb, the page's own title: the top bar shows it from md. */}
      <PageBreadcrumbs items={profileCrumbs(tNav)} className="hidden" />
      <StatsHome
        name={mine.name?.trim() || me.name?.trim() || me.email || tNav('account')}
        avatarUrl={mine.avatarUrl}
        coachHref={
          mine.accountKind === 'COACH' && readModules().coaches ? COACH_PROFILE_HREF : null
        }
        ranking={readModules().ranking}
        initialTab={tab}
        initialSport={asked}
        seed={toMyStatsDto(stats, userId)}
        matchesSeed={
          matches
            ? { items: matches.items.map(toMyMatchDto), nextCursor: matches.nextCursor }
            : undefined
        }
        surveySeed={shown ? toSkillSurveyDto(shown) : null}
        surveySports={SURVEY_SPORTS}
      />
    </ViewerScope>
  );
}
