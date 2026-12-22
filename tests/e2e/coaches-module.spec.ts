import bg from '../../messages/bg.json';
import { test } from './fixtures';
import { destroyClubVenue, seedClubVenue } from './utils/club-page-journey';
import { approveCoach, clearCoachLinks, seedTeaching } from './utils/coach-links-journey';
import {
  coachOpensTheirProfile,
  ownerOpensClubCoaches,
  playerOpensCoaches,
  staffIsNotOfferedClubCoaches,
  venuePagesListWhoTeachesThere,
  type NavLinks,
} from './utils/coaches-module-journey';

/**
 * The coaches module switched on (#570; playwright.config.ts), at 1280 px:
 * each account kind's way in, and a venue page's «Треньори». The phone's run
 * is mobile/coaches-module.spec.ts.
 */
test.use({ viewport: { width: 1280, height: 800 } });

/** The rail, the same for a player's, a coach's and a club's frame. */
const rail: NavLinks = async (page) =>
  page.locator(`aside nav[aria-label="${bg.common.ui.mainNav}"]`);

test('player: «Треньори» in the rail opens the coaches', async ({ playerPage }) => {
  await playerOpensCoaches(playerPage, rail);
});

test('coach: «Профил на треньор» in the rail and on Профил opens their own profile', async ({
  coachPage,
}) => {
  await coachOpensTheirProfile(coachPage, rail);
});

test('club owner: «Треньори» in the club admin opens who teaches at the club', async ({
  authedPage,
  isolatedTenant,
}) => {
  await ownerOpensClubCoaches(authedPage, isolatedTenant, rail);
});

test('staff: no «Треньори» in the club admin, and the page is not theirs', async ({
  staffPage,
  isolatedTenant,
}) => {
  await staffIsNotOfferedClubCoaches(staffPage, isolatedTenant, rail);
});

test('a venue page lists who teaches there, and a venue nobody teaches at has no «Треньори»', async ({
  page,
  coach,
  isolatedTenant,
}) => {
  const tag = `cm${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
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
