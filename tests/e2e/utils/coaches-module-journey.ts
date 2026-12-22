import type { Locator, Page } from '@playwright/test';

import bg from '../../../messages/bg.json';
import { expect } from '../fixtures';
import type { ClubVenue } from './club-page-journey';
import type { IsolatedTenant } from './create-isolated-tenant';
import { streamed } from './streamed';

/**
 * What switching the coaches module on shows (#377, docs/coaches.md → "What
 * the switch does"), as the desktop and the phone spec both walk it (#570).
 * The journeys themselves (approval, links, lessons, reviews) open their pages
 * by address, which answer whether the module is on or not; these are the
 * ways in that only exist while it is on:
 *
 *   player       «Треньори» in the navigation, to the coaches list
 *   coach        «Профил на треньор» in the navigation and on Профил
 *   club owner   «Треньори» in the club admin, to who teaches at the club;
 *                never offered to the desk, whose page it is not
 *   venue page   its «Треньори» lists only who teaches THERE, and is not
 *                drawn at all where nobody does
 *
 * `links(page)` is where the navigation's links are at the spec's width: the
 * rail at 1280 px, the drawer on a phone (the hamburger's, or the club bar's
 * «Още»). It is called after each page is open, since a phone's drawer is
 * opened on the page it is wanted on.
 */
export type NavLinks = (page: Page) => Promise<Locator>;

const n = bg.common.nav;

const navLink = (nav: Locator, label: string) =>
  nav.getByRole('link', { name: label, exact: true });

/** A player's «Треньори» opens the list of coaches. */
export async function playerOpensCoaches(page: Page, links: NavLinks) {
  await page.goto('/venues');
  await streamed(page);
  const item = navLink(await links(page), n.coaches);
  await expect(item).toHaveAttribute('href', '/coaches');
  await item.click();
  await expect(page).toHaveURL(/\/coaches$/);
  await streamed(page);
  await expect(
    page.getByRole('heading', { level: 1, name: bg.coaches.title, exact: true }),
  ).toBeVisible();
}

/**
 * A coach's «Профил на треньор» opens their own profile, and Профил has the
 * way to it too (#545). A coach who has sent nothing yet: the empty form.
 */
export async function coachOpensTheirProfile(page: Page, links: NavLinks) {
  await page.goto('/venues');
  await streamed(page);
  const item = navLink(await links(page), n.coachProfile);
  await expect(item).toHaveAttribute('href', '/me/coach');
  await item.click();
  await expect(page).toHaveURL(/\/me\/coach$/);
  await streamed(page);
  await expect(
    page.getByRole('heading', { level: 1, name: bg.coachProfile.title, exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId('coach-profile')).toHaveAttribute('data-state', 'NONE');

  await page.goto('/me/profile');
  await streamed(page);
  const row = page.getByTestId('profile-coach');
  await expect(row).toHaveText(bg.profile.coach.row);
  await expect(row).toHaveAttribute('href', '/me/coach');
}

/** The club's owner: «Треньори» in the club admin opens the club's coaches page. */
export async function ownerOpensClubCoaches(page: Page, club: IsolatedTenant, links: NavLinks) {
  const slug = club.tenantSlug;
  await page.goto(`/t/${slug}/admin/calendar`);
  await streamed(page);
  const item = navLink(await links(page), n.coaches);
  await expect(item).toHaveAttribute('href', `/t/${slug}/admin/coaches`);
  await item.click();
  await expect(page).toHaveURL(new RegExp(`/t/${slug}/admin/coaches$`));
  await streamed(page);
  await expect(
    page.getByRole('heading', { level: 1, name: bg.admin.coaches.title, exact: true }),
  ).toBeVisible();
  // The board drew: an owner is always offered the invite. Nobody teaches at
  // a new club, and nobody has asked.
  await expect(page.getByTestId('club-coach-invite')).toBeVisible();
  await expect(page.getByTestId('club-coach-card')).toHaveCount(0);
}

/**
 * The desk: who teaches at the club is the owner's and the manager's to
 * decide (decision 4), so staff are not offered the page, and by its address
 * it is the not-found inside their shell.
 */
export async function staffIsNotOfferedClubCoaches(
  page: Page,
  club: IsolatedTenant,
  links: NavLinks,
) {
  const slug = club.tenantSlug;
  await page.goto(`/t/${slug}/admin/calendar`);
  await streamed(page);
  const nav = await links(page);
  // The diary's link first, so an empty list is not a nav that never drew.
  await expect(navLink(nav, n.calendar)).toBeVisible();
  await expect(navLink(nav, n.coaches)).toHaveCount(0);

  await page.goto(`/t/${slug}/admin/coaches`);
  await streamed(page);
  await expect(page.getByTestId('shell-not-found')).toBeVisible();
}

/**
 * A venue page's «Треньори» (#547) is about that venue: the coach who
 * teaches at `taught` is listed there, and the club's other venue, `other`,
 * draws no section at all rather than an empty heading. Signed out.
 */
export async function venuePagesListWhoTeachesThere(
  page: Page,
  coach: { slug: string; name: string },
  taught: ClubVenue,
  other: ClubVenue,
) {
  await page.goto(`/venues/${taught.publicSlug}`);
  await streamed(page);
  await expect(
    page.getByRole('heading', { level: 1, name: taught.name, exact: true }),
  ).toBeVisible();
  const section = page.getByTestId('venue-coaches');
  await expect(
    section.locator(`[data-testid="coach-card"][data-coach="${coach.slug}"]`),
  ).toContainText(coach.name);

  await page.goto(`/venues/${other.publicSlug}`);
  await streamed(page);
  await expect(
    page.getByRole('heading', { level: 1, name: other.name, exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId('venue-coaches')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 2, name: bg.coaches.venue.title })).toHaveCount(
    0,
  );
}
