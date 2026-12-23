import { test } from '../fixtures';
import { type ClubVenue, destroyClubVenue, seedClubVenue } from '../utils/club-page-journey';
import { approveCoach, clearCoachLinks, seedTeaching } from '../utils/coach-links-journey';
import { findACoach, venueCardOpensCoach } from '../utils/coaches-public-journey';

/** Finding a coach, signed out, on a phone (#547). Same steps as the desktop spec. */
const SHOTS = process.env.PLAYERZ_SHOTS_DIR;

test('phone: a visitor finds a coach, opens their page, and goes on to the venue, which lists them', async ({
  page,
  coach,
  isolatedTenant,
}) => {
  const run = Date.now().toString(36);
  const venue = await seedClubVenue(isolatedTenant.tenantId, `q${run}`);
  const slug = await approveCoach(coach.userId, isolatedTenant.userId);
  const linkId = await seedTeaching(coach.userId, {
    tenantId: isolatedTenant.tenantId,
    venueId: venue.venueId,
  });
  let decoy: ClubVenue | undefined;
  try {
    await findACoach(page, { slug, name: coach.name, linkId }, venue, {
      shots: SHOTS,
      tag: 'phone',
    });
    // A second venue, cheaper, so the picker would open on it unless the
    // venue card's `?at=` says otherwise.
    decoy = await seedClubVenue(isolatedTenant.tenantId, `s${run}`);
    await seedTeaching(
      coach.userId,
      { tenantId: isolatedTenant.tenantId, venueId: decoy.venueId },
      3000,
    );
    await venueCardOpensCoach(page, { slug, name: coach.name, linkId }, venue, decoy);
  } finally {
    await clearCoachLinks(coach.userId);
    await destroyClubVenue(venue);
    if (decoy) await destroyClubVenue(decoy);
  }
});
