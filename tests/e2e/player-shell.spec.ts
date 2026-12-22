import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

import bg from '../../messages/bg.json';
import en from '../../messages/en.json';
import { THEME_COOKIE } from '../../src/lib/theme-constants';
import { UI_STORAGE_PREFIX } from '../../src/lib/ui-storage';

import { expect, test } from './fixtures';
import { streamed } from './utils/streamed';
import { grantModerator } from './utils/create-player';
import { settleAnimations } from './utils/settle-animations';

/**
 * The site's frames at 1280 px (#362, owner 2026-10-07): a visitor gets the
 * public header, every signed-in account inflect's AppShell with the sidebar
 * on the LEFT, the same frame the club admin wears.
 *
 *   signed out   the header's Играй and Вход
 *   player,      the rail: Играй · Игри · Треньори · Резервации · Съобщения · Профил (a
 *   coach        coach's «Профил на треньор» before Профил, a grant holder's "Платформа"
 *                under them), the bell and the account menu
 *   club         its club admin's rail, on public pages as in the admin
 *
 * The phone half (the drawer, the bottom bar) is tests/e2e/mobile/player-shell.spec.ts.
 */
test.use({ viewport: { width: 1280, height: 800 } });

const n = bg.common.nav;
const PUBLIC_NAV = `header nav[aria-label="${bg.common.ui.mainNav}"]`;
const RAIL = `aside nav[aria-label="${bg.common.ui.mainNav}"]`;
const TAB_BAR = `nav[aria-label="${n.tabBar}"]`;
/**
 * A player's navigation with the modules on (playwright.config.ts): Игри is
 * open play (#376) and Съобщения messaging (#375), as production has run since
 * 2026-10-13; Треньори is the coaches module (#377, #570).
 */
const PLAYER_NAV = [n.play, n.games, n.coaches, n.bookings, n.messages, n.profile];
/** A coach plays too (decision 3): a player's items, and their own profile before Профил. */
const COACH_NAV = [n.play, n.games, n.coaches, n.bookings, n.messages, n.coachProfile, n.profile];
const MENU_ROWS = '[role="menu"] a, [role="menu"] [data-testid="user-menu-sign-out"]';
const COLLAPSE_KEY = `${UI_STORAGE_PREFIX}:sidebar-collapsed`;

/**
 * Opens the account menu and returns its panel once it has finished fading in
 * (#463). The panel, not the `role="menu"`: since #393 took upstream's menu the
 * menu holds only the menu items, and the identity header, Тема and Език sit
 * beside it in the same popover (upstream #3254, axe aria-required-children).
 */
async function openMenu(page: Page) {
  await page.locator('header').getByTestId('top-chrome-user-menu').click();
  const menu = page.getByRole('menu', { name: bg.nav.accountMenu });
  await expect(menu).toBeVisible();
  const panel = page.getByRole('dialog').filter({ has: menu });
  await settleAnimations(panel);
  return panel;
}

async function expectAxeClean(page: Page, disableRules: string[] = []) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
    .disableRules(disableRules)
    .analyze();
  const report = results.violations
    .map((v) => `  [${v.impact}] ${v.id}: ${v.help}\n    ${v.nodes[0]?.target.join(' ')}`)
    .join('\n');
  expect(results.violations, `axe found:\n${report}`).toEqual([]);
}

test.describe('the frames — desktop', () => {
  test('signed out: the public header, Играй and Вход, and no sidebar', async ({ page }) => {
    await page.goto('/venues');
    await streamed(page);
    await expect(page.locator(PUBLIC_NAV).getByRole('link', { name: n.play })).toBeVisible();
    await expect(page.locator('header a[href="/login"]')).toBeVisible();
    await expect(page.locator('aside')).toHaveCount(0);
    await expect(page.locator(TAB_BAR)).toBeHidden();
    await expect(page.getByTestId('site-footer')).toBeVisible();
  });

  test('player: the left rail, Играй · Игри · Треньори · Резервации · Съобщения · Профил, and the bar hidden', async ({
    playerPage: page,
    player,
  }) => {
    await page.goto('/venues');
    await streamed(page);
    const rail = page.locator(RAIL);
    await expect(rail).toBeVisible();
    await expect(rail.getByRole('link')).toHaveText(PLAYER_NAV);
    // On the LEFT: the rail starts at the window's edge, the page to its right.
    const railBox = (await page.locator('aside').boundingBox())!;
    const mainBox = (await page.locator('main').boundingBox())!;
    expect(railBox.x).toBe(0);
    expect(mainBox.x).toBeGreaterThanOrEqual(railBox.width);

    await rail.getByRole('link', { name: n.bookings }).click();
    await expect(page).toHaveURL(/\/me\/bookings$/);
    await expect(page.getByRole('heading', { level: 1, name: bg.myBookings.title })).toBeVisible();
    await expect(rail).toBeVisible();

    // The top bar: the wordmark home to Играй, the bell, the account menu.
    await expect(page.getByTestId('shell-wordmark')).toHaveAttribute('href', '/venues');
    await expect(page.getByTestId('header-notifications')).toBeVisible();
    await expect(page.locator(TAB_BAR)).toBeHidden();
    await expect(page.getByTestId('site-footer')).toHaveCount(0);
    await expect(page.locator('header a[href="/login"]')).toHaveCount(0);
    await expect(page.locator('a[href^="/t/"]')).toHaveCount(0);

    const menu = await openMenu(page);
    await expect(menu.getByTestId('user-menu-display-name')).toHaveText(player.name);
    await expect(page.locator(MENU_ROWS)).toHaveText([n.profile, bg.common.signOut]);
    await expect(menu.getByTestId('user-menu-theme-row')).toBeVisible();
    await expect(menu.getByTestId('user-menu-language-row')).toBeVisible();
    await page.keyboard.press('Escape');

    // The rail's foot (owner, 2026-10-08): the player, no gear, Изход.
    const foot = page.locator('aside').getByTestId('sidebar-account');
    await expect(foot.getByTestId('sidebar-identity')).toContainText(player.name);
    await expect(foot.getByTestId('sidebar-identity')).toContainText(bg.admin.staff.role.PLAYER);
    await expect(foot.getByTestId('nav-admin-icon')).toHaveCount(0);
    await expect(foot.getByTestId('nav-logout')).toBeVisible();
  });

  test('player: the menu’s Език switches the language, and it holds on the next page', async ({
    playerPage: page,
  }) => {
    await page.goto('/venues');
    await streamed(page);
    const menu = await openMenu(page);
    await menu
      .getByTestId('user-menu-language-row')
      .getByRole('radio', { name: 'English' })
      .click();
    // The record first, then the cookie and the refresh: the page re-renders
    // in English (the rail's own name too), and a fresh request does not flip
    // it back.
    const railEn = page.locator(`aside nav[aria-label="${en.common.ui.mainNav}"]`);
    await expect(railEn.getByRole('link', { name: en.common.nav.play })).toBeVisible();
    await page.keyboard.press('Escape');
    await railEn.getByRole('link', { name: en.common.nav.bookings }).click();
    await expect(page).toHaveURL(/\/me\/bookings$/);
    await expect(page.getByRole('heading', { level: 1, name: en.myBookings.title })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: en.myBookings.title })).toBeVisible();
  });

  test('player: the menu’s Профил opens the page; theme and Изход are the menu’s here', async ({
    playerPage: page,
  }) => {
    await page.goto('/venues');
    await streamed(page);
    const menu = await openMenu(page);
    await menu.getByTestId('user-menu-profile').click();
    await expect(page).toHaveURL(/\/me\/profile$/);
    // The stats home (#690): the settings are behind its gear.
    await page.getByTestId('profile-settings').click();
    await expect(page).toHaveURL(/\/me\/profile\/settings$/);
    await expect(page.getByTestId('profile-language-row')).toBeVisible();
    await expect(page.getByTestId('profile-theme-row')).toBeHidden();
    await expect(page.getByTestId('profile-sign-out')).toBeHidden();
  });

  test('player: signed in, `/` is Играй', async ({ playerPage: page }) => {
    await page.goto('/');
    await streamed(page);
    await expect(page).toHaveURL(/\/venues$/);
    await expect(page.getByRole('heading', { level: 1, name: bg.venues.title })).toBeVisible();
    await expect(page.locator(RAIL)).toBeVisible();
  });

  test('the rail collapses, and stays collapsed from Играй to Резервации', async ({
    playerPage: page,
  }) => {
    await page.goto('/venues');
    await streamed(page);
    const aside = page.locator('aside[data-collapsed]');
    await expect(aside).toHaveAttribute('data-collapsed', 'false');
    await page.getByTestId('sidebar-collapse-toggle').click();
    await expect(aside).toHaveAttribute('data-collapsed', 'true');
    expect(await page.evaluate((k) => localStorage.getItem(k), COLLAPSE_KEY)).toBe('true');

    // One layout for both pages: the frame is not remounted, so it never
    // flashes open on the way.
    await page.locator(RAIL).getByRole('link', { name: n.bookings }).click();
    await expect(page).toHaveURL(/\/me\/bookings$/);
    await expect(aside).toHaveAttribute('data-collapsed', 'true');
  });

  test('coach: a player’s rail, with «Профил на треньор» before Профил', async ({
    coachPage: page,
  }) => {
    await page.goto('/venues');
    await streamed(page);
    await expect(page.locator(RAIL).getByRole('link')).toHaveText(COACH_NAV);
  });

  test('moderator: Платформа in the rail, into the platform and back out', async ({
    playerPage: page,
    player,
    isolatedTenant,
  }) => {
    await grantModerator(player.userId, isolatedTenant.userId);
    await page.goto('/venues');
    await streamed(page);
    const rail = page.locator(RAIL);
    await expect(rail.getByText(n.platform)).toBeVisible();
    await expect(rail.getByRole('link')).toHaveText([...PLAYER_NAV, n.moderation, n.security]);
    // The foot's gear is the platform's, for a grant holder who is no club.
    const gear = page.locator('#admin-icon-link-desktop');
    await expect(gear).toHaveAttribute('href', '/platform');
    await expect(gear).toHaveAttribute('aria-label', n.platform);

    await rail.getByRole('link', { name: n.moderation }).click();
    await expect(page).toHaveURL(/\/platform\/moderation$/);
    await expect(
      page.getByRole('heading', { level: 1, name: bg.platform.moderation.title, exact: true }),
    ).toBeVisible();

    // And back to the site (#347): Играй.
    await page.getByTestId('shell-public-link').click();
    await expect(page).toHaveURL(/\/venues$/);
    await expect(page.locator(RAIL).getByRole('link', { name: n.moderation })).toBeVisible();
  });

  test('club account on /venues: its admin’s rail, never a player’s', async ({
    authedPage: page,
    isolatedTenant,
  }) => {
    const slug = isolatedTenant.tenantSlug;
    await page.goto('/venues');
    await streamed(page);
    const rail = page.locator(RAIL);
    await expect(rail.getByRole('link', { name: n.calendar })).toHaveAttribute(
      'href',
      `/t/${slug}/admin/calendar`,
    );
    await expect(rail.getByRole('link', { name: n.play })).toHaveCount(0);
    await expect(rail.getByRole('link', { name: n.bookings })).toHaveCount(0);
    await expect(page.getByTestId('shell-context-name')).toHaveAttribute(
      'href',
      `/t/${slug}/admin`,
    );
    await expect(page.getByTestId('site-header-admin')).toHaveCount(0);

    await openMenu(page);
    await expect(page.locator(MENU_ROWS)).toHaveText([n.profile, bg.common.signOut]);
    await page.keyboard.press('Escape');

    // The foot names the club and its role, and its gear opens the club
    // admin's home, as on its admin pages.
    const foot = page.locator('aside').getByTestId('sidebar-account');
    await expect(foot).toContainText(`E2E ${slug}`);
    await expect(foot.locator('#admin-icon-link-desktop')).toHaveAttribute(
      'href',
      `/t/${slug}/admin`,
    );

    // A club account cannot book, so Резервации is not its page (audit C12).
    await page.goto('/me/bookings');
    await streamed(page);
    await expect(page).toHaveURL(new RegExp(`/t/${slug}/admin/calendar$`));
  });

  test('club account: public → admin → public, one rail throughout', async ({
    authedPage: page,
    isolatedTenant,
  }) => {
    const slug = isolatedTenant.tenantSlug;
    await page.goto('/venues');
    await streamed(page);
    await page.locator(RAIL).getByRole('link', { name: n.calendar }).click();
    await expect(page).toHaveURL(new RegExp(`/t/${slug}/admin/calendar$`));
    await expect(
      page.getByRole('heading', { level: 1, name: bg.admin.calendar.title, exact: true }),
    ).toBeVisible();

    await page.getByTestId('shell-public-link').click();
    // The club's own page (#356), in the same frame. The URL first, then the
    // destination's own heading: mid-navigation the old page's h1 can still
    // be in <main> beside the new one.
    await expect(page).toHaveURL(new RegExp(`/clubs/${slug}$`));
    await expect(
      page.getByRole('heading', { level: 1, name: `E2E ${slug}`, exact: true }),
    ).toBeVisible();
    await expect(page.locator(RAIL).getByRole('link', { name: n.calendar })).toBeVisible();
  });

  test('/login does not link to itself (#319, audit A05)', async ({ page }) => {
    await page.goto('/login');
    await streamed(page);
    await expect(page.locator(PUBLIC_NAV).getByRole('link', { name: n.play })).toBeVisible();
    await expect(page.locator('header a[href="/login"]')).toHaveCount(0);
  });

  test('the 404 wears the frame: the header for a visitor (audit A06)', async ({ page }) => {
    const res = await page.goto('/no-such-page');
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1, name: bg.notFound.title })).toBeAttached();
    await expect(page.locator(PUBLIC_NAV).getByRole('link', { name: n.play })).toBeVisible();
    const main = page.locator('main');
    await expect(main.getByRole('link', { name: bg.notFound.backToVenues })).toHaveAttribute(
      'href',
      '/venues',
    );
    await expect(main.getByRole('link', { name: bg.notFound.home })).toHaveAttribute('href', '/');
  });

  test('the 404 wears the frame: the rail for a player', async ({ playerPage: page }) => {
    const res = await page.goto('/no-such-page');
    expect(res?.status()).toBe(404);
    await expect(page.locator(RAIL).getByRole('link')).toHaveText(PLAYER_NAV);
    await expect(
      page.locator('main').getByRole('link', { name: bg.notFound.backToVenues }),
    ).toBeVisible();
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`axe, ${theme}: the player shell on /venues, best practice included`, async ({
      playerPage: page,
      baseURL,
    }) => {
      await page.context().addCookies([{ name: THEME_COOKIE, value: theme, url: baseURL! }]);
      await page.goto('/venues');
      await streamed(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.getByRole('heading', { level: 1, name: bg.venues.title })).toBeVisible();
      await expect(page.locator('main')).toHaveCount(1);
      await expectAxeClean(page);
    });

    test(`axe, ${theme}: the account menu open (Тема, Език, Профил, Изход)`, async ({
      playerPage: page,
      baseURL,
    }) => {
      await page.context().addCookies([{ name: THEME_COOKIE, value: theme, url: baseURL! }]);
      await page.goto('/venues');
      await streamed(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const menu = await openMenu(page);
      await expect(menu.getByTestId('user-menu-language-row')).toBeVisible();
      // Two rules off, both the vendored menu's own markup, filed upstream as
      // RodnaPamet/inflect-compliance#3254: its theme and language rows sit
      // inside `role="menu"` (aria-required-children), and the popover's
      // dialog has no name (aria-dialog-name). Every other rule runs.
      await expectAxeClean(page, ['aria-required-children', 'aria-dialog-name']);
    });

    test(`axe, ${theme}: a club account’s frame on /venues`, async ({
      authedPage: page,
      baseURL,
    }) => {
      await page.context().addCookies([{ name: THEME_COOKIE, value: theme, url: baseURL! }]);
      await page.goto('/venues');
      await streamed(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.getByRole('heading', { level: 1, name: bg.venues.title })).toBeVisible();
      await expectAxeClean(page);
    });
  }
});
