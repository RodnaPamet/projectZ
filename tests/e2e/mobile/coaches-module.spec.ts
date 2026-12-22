import type { Page } from '@playwright/test';

import bg from '../../../messages/bg.json';
import { expect, test } from '../fixtures';
import { destroyClubVenue, seedClubVenue } from '../utils/club-page-journey';
import { approveCoach, clearCoachLinks, seedTeaching } from '../utils/coach-links-journey';
import {
  coachOpensTheirProfile,
  ownerOpensClubCoaches,
  playerOpensCoaches,
  staffIsNotOfferedClubCoaches,
  venuePagesListWhoTeachesThere,
  type NavLinks,
} from '../utils/coaches-module-journey';
import { settleAnimations } from '../utils/settle-animations';

/**
 * The coaches module switched on (#570), on a 393 px phone: the same ways in
 * as the desktop spec, from the drawer. «Треньори» and «Профил на треньор»
 * are never tabs (the bar holds four), and a club's «Треньори» is in the
 * long tail behind «Още».
 */

async function openedDrawer(page: Page, trigger: string) {
  await page.getByTestId(trigger).tap();
  const drawer = page.getByRole('dialog', { name: bg.common.nav.menu });
  await expect(drawer).toBeVisible();
  await settleAnimations(drawer);
  return drawer;
}

/** A player's and a coach's drawer, from the top bar's hamburger. */
const hamburger: NavLinks = (page) => openedDrawer(page, 'nav-toggle');
/** A club's drawer, from the bottom bar's «Още». */
const more: NavLinks = (page) => openedDrawer(page, 'bottom-tab-more');

test('phone: a player’s «Треньори» is in the drawer and opens the coaches', async ({
  playerPage,
}) => {
  await playerOpensCoaches(playerPage, hamburger);
});

test('phone: a coach’s «Профил на треньор» is in the drawer and on Профил', async ({
  coachPage,
}) => {
  await coachOpensTheirProfile(coachPage, hamburger);
});

test('phone: the club owner’s «Треньори» is behind «Още»', async ({
  authedPage,
  isolatedTenant,
}) => {
  await ownerOpensClubCoaches(authedPage, isolatedTenant, more);
});

test('phone: staff find no «Треньори» behind «Още»', async ({ staffPage, isolatedTenant }) => {
  await staffIsNotOfferedClubCoaches(staffPage, isolatedTenant, more);
});

test('phone: a venue page lists who teaches there, and only there', async ({
  page,
  coach,
  isolatedTenant,
}) => {
  const tag = `cp${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const taught = await seedClubVenue(isolatedTenant.tenantId, `${tag}a`);
  const other = await seedClubVenue(isolatedTenant.tenantId, `${tag}b`);
  const slug = await approveCoach(coach.userId, isolatedTenant.userId);
  await seedTeaching(coach.userId, { tenantId: isolatedTenant.tenantId, venueId: taught.venueId });
  try {
    await venuePagesListWhoTeachesThere(page, { slug, name: coach.name }, taught, other);
  } finally {
    await clearCoachLinks(coach.userId);
    await destroyClubVenue(taught);
    await destroyClubVenue(other);
  }
});
