import type { BreadcrumbItem } from '@/components/ui/breadcrumbs';
import { PLAY_PATH } from '@/lib/auth/landing';
import { COACH_PROFILE_HREF } from '@/lib/coaches/hrefs';
import type { ResourceNouns } from '@/lib/sports/resource-kinds';

import {
  clubAdminHref,
  clubAdminNav,
  type ChromeModules,
  MODULE_HREFS,
  navLabel,
  type NounWords,
  PLATFORM_HREF,
  platformNav,
  PROFILE_HREF,
  PROFILE_SETTINGS_HREF,
} from './nav-items';

/**
 * EVERY SHELL PAGE'S BREADCRUMBS (#362, owner 2026-10-08: the top bar's left
 * slot as upstream's `TopChrome` has it).
 *
 * A page builds its trail here, on the server, and hands it to the vendored
 * `PageBreadcrumbs`, which pushes it into the shell's `BreadcrumbsProvider`
 * (the top bar draws it from `md`) and draws it inline below `md`, as
 * upstream's pages do. The labels and hrefs come from the nav's own items, so
 * a crumb never names a page differently from the sidebar: the courts screen
 * is "Писти" at a karting club here too. Plain data, no component: the page
 * is a server component and `PageBreadcrumbs` a client one.
 *
 * The last crumb is the page itself: the vendored `Breadcrumbs` draws it as
 * the current page, never as a link, whatever its href.
 */

const EVERY_MODULE: ChromeModules = {
  openPlay: true,
  messaging: true,
  coaches: true,
  ranking: true,
};

/** `common.nav`, as the server page holds it. */
type NavT = (key: string, values?: Record<string, string>) => string;

/** A page that is the trail's leaf: its own name, from the page's data. */
const leaf = (label: string | null | undefined): BreadcrumbItem[] => (label ? [{ label }] : []);

/** Играй, and a page under it (a venue, a club). */
export function playCrumbs(t: NavT, page?: string | null): BreadcrumbItem[] {
  return [{ label: t('play'), href: PLAY_PATH }, ...leaf(page)];
}

/** Резервации, and one booking (its venue's name, the page's heading). */
export function bookingsCrumbs(t: NavT, booking?: string | null): BreadcrumbItem[] {
  return [{ label: t('bookings'), href: '/me/bookings' }, ...leaf(booking)];
}

/** Съобщения (#375), and a page under it: a conversation, or a new one. */
/** Игри (#376): the tab, and a page under it. */
export function gamesCrumbs(t: NavT, page?: string | null): BreadcrumbItem[] {
  return [{ label: t('games'), href: MODULE_HREFS.openPlay }, ...leaf(page)];
}

export function messagesCrumbs(t: NavT, page?: string | null): BreadcrumbItem[] {
  return [{ label: t('messages'), href: MODULE_HREFS.messaging }, ...leaf(page)];
}

/** Профил. */
export function profileCrumbs(t: NavT): BreadcrumbItem[] {
  return [{ label: t('profile'), href: PROFILE_HREF }];
}

/**
 * Профил, then a sport's national ranking (#795): the stats home links to it
 * from the player's place, so Профил is the way there. Its title the leaf.
 */
export function rankingCrumbs(t: NavT, page?: string | null): BreadcrumbItem[] {
  return [...profileCrumbs(t), ...leaf(page)];
}

/** Профил, then «Настройки» (#690): the account's settings, behind the stats home's gear. */
export function profileSettingsCrumbs(t: NavT): BreadcrumbItem[] {
  return [...profileCrumbs(t), { label: t('profileSettings'), href: PROFILE_SETTINGS_HREF }];
}

/** Профил › Настройки, where «Отбори» is (#690), then a saved team (#751), its name the leaf. */
export function teamCrumbs(t: NavT, team?: string | null): BreadcrumbItem[] {
  return [...profileSettingsCrumbs(t), ...leaf(team)];
}

/**
 * Профил, then «Профил на треньор» (#545): a coach's own profile hangs off the
 * account's. Not under «Настройки» as «Отбори» is (#690): the stats home has
 * its own button to it, beside the gear, so Профил is the way there.
 */
export function coachProfileCrumbs(t: NavT): BreadcrumbItem[] {
  return [...profileCrumbs(t), { label: t('coachProfile'), href: COACH_PROFILE_HREF }];
}

/** Треньори, and one coach (their name, the page's heading) (#547). */
export function coachesCrumbs(t: NavT, coach?: string | null): BreadcrumbItem[] {
  return [{ label: t('coaches'), href: MODULE_HREFS.coaches }, ...leaf(coach)];
}

/** The club admin's pages, by their segment under `/t/{slug}/admin`. */
export type ClubAdminPage =
  | 'calendar'
  | 'messages'
  | 'courts'
  | 'pricing'
  | 'photos'
  | 'players'
  | 'staff'
  | 'coaches'
  | 'results'
  | 'tournaments'
  | 'reports';

/**
 * Администрация (the club admin's home), and one of its pages under the
 * label the sidebar gives it. Without a page, the home alone.
 */
export function clubAdminCrumbs(
  slug: string,
  t: NavT,
  page?: ClubAdminPage,
  nouns?: ResourceNouns,
  /** The noun forms, for a page named after several kinds of resource (#477). */
  words?: NounWords,
): BreadcrumbItem[] {
  const home: BreadcrumbItem = { label: t('admin'), href: clubAdminHref(slug) };
  if (!page) return [home];
  const href = `${clubAdminHref(slug)}/${page}`;
  // Every module on: a crumb names a page that exists, whatever the flags say.
  const item = clubAdminNav(slug, nouns, EVERY_MODULE)
    .flatMap((s) => s.items)
    .find((i) => i.href === href);
  if (!item) throw new Error(`clubAdminCrumbs: no club admin page "${page}"`);
  return [home, { label: navLabel(item, t, words), href }];
}

/** The platform's pages, by their segment under `/platform`. */
export type PlatformPage =
  'moderation' | 'fees' | 'clubs' | 'usage' | 'coaches' | 'contact-requests' | 'security';

/** Платформа, one of its pages under the sidebar's label, and a leaf below it. */
export function platformCrumbs(
  t: NavT,
  page: PlatformPage,
  below?: string | null,
): BreadcrumbItem[] {
  const href = `${PLATFORM_HREF}/${page}`;
  const item = platformNav()
    .flatMap((s) => s.items)
    .find((i) => i.href === href);
  if (!item) throw new Error(`platformCrumbs: no platform page "${page}"`);
  return [
    { label: t('platform'), href: PLATFORM_HREF },
    { label: t(item.labelKey), href },
    ...leaf(below),
  ];
}
