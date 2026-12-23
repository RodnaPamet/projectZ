import { redirect } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';

import {
  AccountNotFoundForDeletionError,
  readMyDeletionStanding,
  type DeletionStanding,
} from '@/app-layer/usecases/account-deletion';
import { getMyCalendarStatus } from '@/app-layer/usecases/google-calendar';
import { googleCalendarSyncOn } from '@/app-layer/usecases/google-calendar-sync';
import { getMe } from '@/app-layer/usecases/me';
import { getMyNotificationSettings } from '@/app-layer/usecases/my-notifications';
import { myRatings } from '@/app-layer/usecases/shown-ratings';
import { profileSettingsCrumbs } from '@/components/layout/crumbs';
import { COACH_PROFILE_HREF } from '@/lib/coaches/hrefs';
import { PageBreadcrumbs } from '@/components/layout/PageBreadcrumbs';
import { playerChrome } from '@/components/layout/player-chrome';
import { requireSignedIn } from '@/lib/auth/page-context';
import type { DeletionStandingView } from '@/components/profile/DeleteAccountSection';
import { ViewerScope } from '@/lib/data/provider';
import { DEFAULT_LOCALE, isLocale } from '@/lib/i18n/locales';
import { legalHrefs } from '@/lib/legal/texts';
import { readModules } from '@/lib/modules';

import { ProfileView } from '../ProfileView';

/** The standing, with its instants as ISO strings for the client section. */
function standingView(s: DeletionStanding): DeletionStandingView {
  if (s.kind === 'club') return s;
  const credit = s.credit.map((c) => ({ club: c.club, balanceCents: c.balanceCents }));
  if (s.kind === 'allowed') return { kind: 'allowed', credit };
  return {
    kind: 'blocked',
    credit,
    total: s.total,
    lessons: s.lessons,
    tournaments: s.tournaments,
    bookings: s.bookings.map((b) => ({
      bookingId: b.bookingId,
      venueName: b.venueName,
      courtName: b.courtName,
      timezone: b.timezone,
      startTs: b.startTs.toISOString(),
      endTs: b.endTs.toISOString(),
      role: b.role,
      cure: b.cure,
      cancellableUntil: b.cancellableUntil.toISOString(),
      deletableFrom: b.deletableFrom.toISOString(),
    })),
  };
}

/** Null for an account that is gone (deleted in another tab): the page then signs in again. */
async function readStanding(userId: string): Promise<DeletionStanding | null> {
  try {
    return await readMyDeletionStanding(userId);
  } catch (err) {
    if (err instanceof AccountNotFoundForDeletionError) return null;
    throw err;
  }
}

export async function generateMetadata() {
  const t = await getTranslations('profile');
  return { title: t('settingsMetaTitle') };
}

/**
 * `/me/profile/settings` (#690): the account's settings, behind the gear of
 * the stats home (owner 2026-12-22, as on the phone). Everything that was on
 * `/me/profile` (#362) before it held the statistics, unchanged, for every
 * kind of account: a club account, which has no statistics, is sent here
 * from `/me/profile`.
 *
 * Below `md` this is where the account lives: identity, language, theme, the
 * privacy row, "Платформа" for a holder of a live platform grant, and sign-out.
 * From `md` the account menu keeps the theme and sign-out itself (see
 * `ProfileView`).
 *
 * #359 adds the display name and the sports with their levels, between the
 * identity and the settings.
 *
 * Who is asking comes from `playerChrome`, the chrome's own request-cached
 * read. The queries this page adds run in parallel: `getMe`, the account the
 * #359 sections edit, as `GET /api/v1/me` answers it; and the email settings
 * (#367), as `GET /api/v1/me/notification-settings` answers them. The
 * platform row is shown only when that read found a live grant; `/platform`
 * authorises for itself.
 */
export default async function ProfileSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ googleCalendar?: string | string[] }>;
}) {
  const userId = await requireSignedIn();
  if (!userId) redirect('/login?next=/me/profile/settings');

  const [{ me, platformHref }, mine, notificationSettings, standing, tNav, locale] =
    await Promise.all([
      playerChrome(),
      getMe(userId),
      getMyNotificationSettings(userId),
      // "Изтриване на профила" (#370): may this account delete itself, and if
      // not, why. The API decides again when the button is pressed.
      readStanding(userId),
      getTranslations('common.nav'),
      getLocale(),
    ]);
  const legal = await legalHrefs(isLocale(locale) ? locale : DEFAULT_LOCALE);
  if (!me || !mine || !notificationSettings || !standing)
    redirect('/login?next=/me/profile/settings');
  // «Класиране» (#576): a player's, while the ranking module is on.
  const ratings =
    readModules().ranking && mine.accountKind !== 'CLUB' ? await myRatings(userId) : null;
  // «Синхронизирай с Google Календар» (owner 2026-11-14): a player's or a
  // coach's, while GOOGLE_CALENDAR_SYNC is on. `?googleCalendar=` is how the
  // consent comes back.
  const calendar =
    googleCalendarSyncOn() && mine.accountKind !== 'CLUB'
      ? await getMyCalendarStatus(userId, locale)
      : null;
  // Where Google's consent comes back to (`WEB_RETURN_PATH`).
  const back = (await searchParams).googleCalendar;
  const calendarResult = typeof back === 'string' ? back : null;

  // #359's sections read and write `GET`/`PATCH /api/v1/me`; this is their
  // seed, from the same use case, so the first paint is the account and not a
  // skeleton. ViewerScope sends this page's user id with every read and write
  // (409 VIEWER_CHANGED if the tab outlives a switch of account).
  return (
    <ViewerScope viewerId={userId}>
      {/* Профил › Настройки: the top bar shows it from md. */}
      <PageBreadcrumbs items={profileSettingsCrumbs(tNav)} className="hidden" />
      <ProfileView
        name={me.name}
        email={me.email}
        platformHref={platformHref}
        coachHref={
          mine.accountKind === 'COACH' && readModules().coaches ? COACH_PROFILE_HREF : null
        }
        account={mine}
        showSports={mine.accountKind !== 'CLUB'}
        notificationSettings={notificationSettings}
        deletion={standingView(standing)}
        legal={legal}
        calendar={calendar}
        calendarResult={calendarResult}
        ratings={
          ratings
            ? {
                public: ratings.public,
                items: ratings.items.map((r) => ({
                  ...r,
                  lastPlayedAt: r.lastPlayedAt?.toISOString() ?? null,
                })),
              }
            : null
        }
      />
    </ViewerScope>
  );
}
