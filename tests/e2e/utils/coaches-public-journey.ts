import type { Page } from '@playwright/test';

import bg from '../../../messages/bg.json';
import { expect } from '../fixtures';
import { expectAxeClean } from './booking-detail-journey';
import type { ClubVenue } from './club-page-journey';
import { streamed } from './streamed';

/**
 * Finding a coach (#547), signed out, as the desktop and the phone spec both
 * run it: «Треньори», the coach's card, their page, and from there the venue
 * where they teach, whose page lists them under its own «Треньори» (#570: the
 * section is drawn only while the module is on, as it is for the run). Then
 * `venueCardOpensCoach` follows that card back to the coach.
 */

const t = bg.coaches;

const shot = async (page: Page, dir: string | undefined, name: string) => {
  if (dir) await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
};

export async function findACoach(
  page: Page,
  coach: { slug: string; name: string; linkId: string },
  venue: ClubVenue,
  opts: { shots?: string; tag: string },
) {
  await page.goto('/coaches');
  await streamed(page);
  await expect(page.getByRole('heading', { level: 1, name: t.title, exact: true })).toBeVisible();
  // By the address, not the name: another run's coach may be listed too.
  const card = page.locator(`[data-testid="coach-card"][data-coach="${coach.slug}"]`);
  await expect(card).toBeVisible();
  await expect(card).toContainText(coach.name);
  await expect(card).toContainText('Падел');
  await expect(card.getByTestId('coach-card-price')).toContainText('40,00');
  await expectAxeClean(page);
  await shot(page, opts.shots, `public-${opts.tag}-1-list`);

  await card.click();
  await expect(page).toHaveURL(new RegExp(`/coaches/${coach.slug}$`));
  await streamed(page);
  await expect(
    page.getByRole('heading', { level: 1, name: coach.name, exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId('coach-page-sports')).toContainText('Падел: нива 1–5');
  const where = page.getByTestId('coach-page-venue');
  await expect(where).toHaveCount(1);
  await expect(where).toContainText('40,00');
  await expect(where).toContainText('уроци по 60, 120 мин');
  await expect(where).toContainText('за група 60,00');
  await expect(page.getByText(t.page.courtNote)).toBeVisible();
  // Structured data is in the HTML the server sent.
  const ld = await page.locator('script[type="application/ld+json"]').first().textContent();
  expect(JSON.parse(ld ?? '{}')).toMatchObject({ '@type': 'Person', name: coach.name });
  await expectAxeClean(page);
  await shot(page, opts.shots, `public-${opts.tag}-2-coach`);

  // From the coach to the venue they teach at.
  await where.getByRole('link', { name: venue.name, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/venues/${venue.publicSlug}$`));
  await streamed(page);

  // The venue's «Треньори»: the same coach, at this venue's rate, and their
  // card names this venue's link for the coach's page to open on.
  const section = page.getByTestId('venue-coaches');
  await expect(section).toBeVisible();
  await expect(section.getByRole('heading', { level: 2, name: t.venue.title })).toBeVisible();
  await expect(section.getByRole('link', { name: t.venue.all })).toHaveAttribute(
    'href',
    '/coaches',
  );
  const here = section.locator(`[data-testid="coach-card"][data-coach="${coach.slug}"]`);
  await expect(here).toHaveCount(1);
  await expect(here).toContainText(coach.name);
  await expect(here.getByTestId('coach-card-price')).toContainText('40,00');
  await expect(here).toHaveAttribute(
    'href',
    `/coaches/${coach.slug}?at=${encodeURIComponent(coach.linkId)}`,
  );
  await expectAxeClean(page);
  await shot(page, opts.shots, `public-${opts.tag}-3-venue`);
}

/**
 * From the venue page `findACoach` ends on, the coach's card back to their
 * page, whose lesson picker is on THIS venue. The spec has by now also put
 * the coach at `decoy`, more cheaply: the picker's own first choice is the
 * cheapest venue, so only a page that reads `?at=` lands on `venue`.
 */
export async function venueCardOpensCoach(
  page: Page,
  coach: { slug: string; name: string; linkId: string },
  venue: ClubVenue,
  decoy: ClubVenue,
) {
  const here = page
    .getByTestId('venue-coaches')
    .locator(`[data-testid="coach-card"][data-coach="${coach.slug}"]`);
  await here.click();
  await expect(page).toHaveURL(
    new RegExp(`/coaches/${coach.slug}\\?at=${encodeURIComponent(coach.linkId)}`),
  );
  await streamed(page);
  await expect(
    page.getByRole('heading', { level: 1, name: coach.name, exact: true }),
  ).toBeVisible();
  // Both venues are on the page, so the picker had the decoy to choose.
  await expect(page.getByTestId('coach-page-venue')).toHaveCount(2);
  const where = page.getByTestId('lesson-booking').getByTestId('lesson-venue');
  await expect(where).toContainText(venue.name);
  await expect(where).not.toContainText(decoy.name);
}
