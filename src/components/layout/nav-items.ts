import { PLAY_PATH, type LandingDecision } from '@/lib/auth/landing';
import { COACH_PROFILE_HREF, COACHES_HREF } from '@/lib/coaches/hrefs';
import type { PlatformCapability } from '@/lib/platform/capabilities';
import type { Permission } from '@/lib/permissions';
import type { NounListValues } from '@/lib/sports/noun-list';
import { nounsOf, type ResourceNouns } from '@/lib/sports/resource-kinds';

/**
 * What the signed-in shells and the public chrome link to — data, not a component.
 *
 * ═══ WHY THIS MODULE HAS NO DIRECTIVE ═══
 *
 * The builders lived in the old `AppNav.tsx`, which is `'use client'`, and the
 * club layout — a Server Component — CALLED them. React Server Components
 * forbid that: every export of a client module is a client reference on the
 * server, and calling one throws
 *
 *   Attempted to call playerNav() from the server but playerNav is on the
 *   client. It's not possible to invoke a client function from the server.
 *
 * So every page under `/t/[slug]` answered 500 from #195 until #227 moved them
 * here. The admin layouts call these on the server, filter them by the
 * database-resolved permissions, translate the labels, and hand the shell
 * plain data. `client-boundary` holds that line.
 *
 * ═══ WHAT IS NOT HERE ANY MORE (#260) ═══
 *
 * `playerNav` linked `/t/{slug}/open-play`, `/coaches` and `/my-bookings`,
 * none of which has ever existed: three links to a 404, each prefetching that
 * 404 as it scrolled into view (#267). A CLUB account (#263) never sees player
 * links anyway, and players get their own bottom tab bar (T20), so the builder
 * went with them. `tests/guardrails/nav-hrefs-resolve.test.ts` now fails any
 * href here that has no `page.tsx` behind it.
 */

/**
 * The glyph a row or a tab shows. A key, because a component cannot cross to
 * the client as a prop; `nav-icons.tsx` maps each to its Nucleo glyph.
 */
export type NavIconKey =
  | 'calendar'
  | 'courts'
  | 'pricing'
  | 'photos'
  | 'players'
  | 'staff'
  | 'reports'
  | 'moderation'
  | 'fees'
  | 'clubs'
  | 'usage'
  | 'security'
  | 'contactRequests'
  | 'coaches'
  | 'results'
  | 'tournaments'
  // The player shell and the bottom tab bar (#362).
  | 'discover'
  | 'games'
  | 'bookings'
  | 'messages'
  | 'profile'
  | 'coachProfile'
  | 'signIn';

export interface NavItem {
  href: string;
  /**
   * A key under `common.nav`, NOT display text.
   *
   * These were literal English once — 'Play', 'Calendar', 'Courts' — in the
   * nav of an app whose default locale is Bulgarian. `i18n-no-hardcoded-copy`
   * reads JSX text and copy-carrying attributes, and copy declared in a data
   * structure and rendered through a variable was invisible to it. Naming the
   * field `labelKey`, not `label`, keeps a key from inviting text back in.
   */
  labelKey: string;
  /**
   * The resources a `several.` label names (#477): its `{Nouns}` is filled
   * from them when the label is translated (`toShellSections`, the crumbs).
   */
  labelNouns?: ResourceNouns;
  iconKey: NavIconKey;
  /**
   * The router's prefetch for this link. Always `'auto'`, by type.
   *
   * docs/perf/navigation-policy.md: admin links fetch each dynamic route down
   * to its `loading.tsx`, never in full. A fully prefetched diary would live
   * under `staleTimes.static` and could be 180 s old on the tap, and every
   * revalidating admin write would re-prefetch each such link in full. The
   * vendored NavItem defaults to a full prefetch (upstream's choice), so the
   * value is carried on every item rather than left to that default.
   */
  prefetch: 'auto';
}

/** A club item, shown only to a member whose role holds `requires`. */
export interface ClubNavItem extends NavItem {
  requires: Permission;
}

/**
 * A platform item, shown only to a holder of a live grant carrying `requires` —
 * or, for `'ANY_GRANT'`, to the holder of any live grant at all. That is the
 * security page (#262): enrolling a second factor is open to every grant
 * holder, whatever their grant carries.
 */
export interface PlatformNavItem extends NavItem {
  requires: PlatformCapability | 'ANY_GRANT';
}

/** Whether a holder of `capabilities` is shown `item`. Hiding only; the API authorises. */
export function platformItemAllowed(
  item: PlatformNavItem,
  capabilities: readonly PlatformCapability[],
): boolean {
  return item.requires === 'ANY_GRANT'
    ? capabilities.length > 0
    : capabilities.includes(item.requires);
}

export interface NavSection<T extends NavItem = NavItem> {
  /** A key under `common.nav`. The first section has none: it is the home row. */
  titleKey?: string;
  items: T[];
}

/**
 * The courts screen's nav label by the club's resources (P51, #362, #454,
 * #477), in the catalogue's noun layout: the court wording at the plain key,
 * each other noun's under its name, and a list of several under `several.`,
 * its `{Nouns}` filled from `labelNouns` when the label is translated.
 */
function courtsLabel(nouns: ResourceNouns): Pick<NavItem, 'labelKey' | 'labelNouns'> {
  const held = nounsOf(nouns);
  if (held.length > 1) return { labelKey: 'several.courts', labelNouns: nouns };
  return { labelKey: held[0] === 'court' ? 'courts' : `${held[0]}.courts` };
}

/**
 * The club-admin surface. Every item is permission-gated, and the gate is the
 * same permission the page itself demands, so a link is never shown to
 * somebody the page would refuse (`route-permission-coverage`).
 *
 *   (no title)  Calendar — the diary, where staff spend the day
 *   Venue       Courts, Pricing, Photos and info (#366)
 *   People      Players, Staff
 *   Finance     Reports and fee (#372): OWNER and MANAGER only
 *
 * A COACH holds none of these permissions (#377): the club's players list is
 * not a coach's to read, and a coach at a club sees no club admin screen.
 *
 * Съобщения (#375), the club's shared inbox, sits beside the diary once the
 * messaging module is on: OWNER, MANAGER and STAFF hold `messages.club`.
 *
 * `nouns` names the courts screen after what the club plays on (P51, #362,
 * #454): "Писти" at a club of tracks only, "Игрища" at one of pitches only,
 * "Кортове и игрища" at one with both, as the screen's own heading does
 * (`clubResourceNouns`).
 */
export function clubAdminNav(
  slug: string,
  nouns: ResourceNouns = 'court',
  modules: ChromeModules = MODULES_OFF,
): NavSection<ClubNavItem>[] {
  const href = (page: string) => `/t/${slug}/admin/${page}`;
  return [
    {
      items: [
        {
          href: href('calendar'),
          labelKey: 'calendar',
          iconKey: 'calendar',
          requires: 'bookings.view_all',
          prefetch: 'auto',
        },
        ...(modules.messaging
          ? [
              {
                href: href('messages'),
                labelKey: 'messages',
                iconKey: 'messages' as const,
                requires: 'messages.club' as const,
                prefetch: 'auto' as const,
              },
            ]
          : []),
        // A disputed result waits here for the desk to decide it (#575), and
        // the club's tournaments are run from here (#579; the desk too,
        // decision 52), once the ranking module is on. The diary's permission.
        ...(modules.ranking
          ? [
              {
                href: href('results'),
                labelKey: 'results',
                iconKey: 'results' as const,
                requires: 'bookings.view_all' as const,
                prefetch: 'auto' as const,
              },
              {
                href: href('tournaments'),
                labelKey: 'tournaments',
                iconKey: 'tournaments' as const,
                requires: 'bookings.view_all' as const,
                prefetch: 'auto' as const,
              },
            ]
          : []),
      ],
    },
    {
      titleKey: 'sectionVenue',
      items: [
        {
          href: href('courts'),
          ...courtsLabel(nouns),
          iconKey: 'courts',
          requires: 'courts.manage',
          prefetch: 'auto',
        },
        {
          href: href('pricing'),
          labelKey: 'pricing',
          iconKey: 'pricing',
          requires: 'admin.pricing_manage',
          prefetch: 'auto',
        },
        {
          // "Снимки" (#366), the page "Снимки и информация": the drawer's long
          // tail on a phone, never a tab. The full name was clipped by the
          // vendored rail at 1280 px (audit C09's check), so the link is short
          // and the page heading says it all. The page asks the same permission.
          href: href('photos'),
          labelKey: 'photos',
          iconKey: 'photos',
          requires: 'admin.venue_manage',
          prefetch: 'auto',
        },
      ],
    },
    {
      titleKey: 'sectionPeople',
      items: [
        {
          href: href('players'),
          labelKey: 'players',
          iconKey: 'players',
          requires: 'players.view',
          prefetch: 'auto',
        },
        {
          href: href('staff'),
          labelKey: 'staff',
          iconKey: 'staff',
          requires: 'admin.staff_manage',
          prefetch: 'auto',
        },
        // Who teaches at the club, and who is asking to (#546), once the
        // coaches module is on. The owner's and the manager's, like the staff.
        ...(modules.coaches
          ? [
              {
                href: href('coaches'),
                labelKey: 'coaches',
                iconKey: 'coaches' as const,
                requires: 'admin.staff_manage' as const,
                prefetch: 'auto' as const,
              },
            ]
          : []),
      ],
    },
    {
      titleKey: 'sectionFinance',
      items: [
        {
          // "Отчети и такса" (#372): the monthly fee statement and its CSV.
          // `admin.billing_manage` is OWNER and MANAGER; the page and the
          // statement API ask the same, so STAFF never see the link.
          href: href('reports'),
          labelKey: 'reports',
          iconKey: 'reports',
          requires: 'admin.billing_manage',
          prefetch: 'auto',
        },
      ],
    },
  ];
}

/**
 * Where "Публична страница ↗" leads from a club's admin (#347, #362): the
 * club's own public page, `/clubs/{slug}` (#356), which lists every venue it
 * runs — or says it has none yet. It replaced the club's first live venue
 * page, which needed a database read on every admin render to find.
 */
export function clubPublicHref(clubSlug: string): string {
  return `/clubs/${encodeURIComponent(clubSlug)}`;
}

/** The platform surface: what a holder of a platform grant can open. */
export function platformNav(): NavSection<PlatformNavItem>[] {
  return [
    {
      items: [
        {
          href: '/platform/moderation',
          labelKey: 'moderation',
          iconKey: 'moderation',
          requires: 'REVIEW_MODERATE',
          prefetch: 'auto',
        },
        {
          // Every club's fee for a month, to invoice from (#372). Reading is
          // TENANT_READ; changing a club's terms on the page needs
          // CLUB_FEE_MANAGE as well, and the page only shows that control to
          // a grant that carries it.
          href: '/platform/fees',
          labelKey: 'fees',
          iconKey: 'fees',
          requires: 'TENANT_READ',
          prefetch: 'auto',
        },
        {
          // Every club and its status (#254). Reading is TENANT_READ;
          // suspending, closing or reopening one needs TENANT_SUSPEND and a
          // step-up, and the page shows those controls only to a grant that
          // carries it.
          href: '/platform/clubs',
          labelKey: 'clubs',
          iconKey: 'clubs',
          requires: 'TENANT_READ',
          prefetch: 'auto',
        },
        {
          // The pilot's numbers (#371): a read, so TENANT_READ and no step-up.
          href: '/platform/usage',
          labelKey: 'usage',
          iconKey: 'usage',
          requires: 'TENANT_READ',
          prefetch: 'auto',
        },
        {
          // The coaches' profiles sent for approval (#545). COACH_APPROVE is a
          // write capability, so the page asks for a step-up before it reads.
          href: '/platform/coaches',
          labelKey: 'coaches',
          iconKey: 'coaches',
          requires: 'COACH_APPROVE',
          prefetch: 'auto',
        },
        {
          // The landing page's club enquiries (#369).
          href: '/platform/contact-requests',
          labelKey: 'contactRequests',
          iconKey: 'contactRequests',
          requires: 'CONTACT_READ',
          prefetch: 'auto',
        },
        {
          href: '/platform/security',
          labelKey: 'security',
          iconKey: 'security',
          requires: 'ANY_GRANT',
          prefetch: 'auto',
        },
      ],
    },
  ];
}

/**
 * What the shell receives: the visible sections, labels already translated on
 * the server. Plain data, so it crosses into the client shell as props.
 */
export interface ShellNavItem {
  href: string;
  label: string;
  iconKey: NavIconKey;
  prefetch: 'auto';
}

export interface ShellNavSection {
  title?: string;
  items: ShellNavItem[];
}

/**
 * Keep the items `allows` admits, and drop any section left empty.
 *
 * Hiding a link is a courtesy, NOT a security control: every page and every
 * Server Action authorises itself. This only keeps the nav from offering a
 * page that would refuse the viewer.
 */
export function visibleSections<T extends NavItem>(
  sections: NavSection<T>[],
  allows: (item: T) => boolean,
): NavSection<T>[] {
  return sections
    .map((s) => ({ ...s, items: s.items.filter(allows) }))
    .filter((s) => s.items.length > 0);
}

/** A list of nouns in every form a `several.` label can ask for (noun-list.ts). */
export type NounWords = (list: ResourceNouns) => NounListValues;

/**
 * An item's label: its key, with a list of nouns filled in when it names
 * several (#477). Without the words to fill it, the courts' plain label.
 */
export function navLabel(
  item: Pick<NavItem, 'labelKey' | 'labelNouns'>,
  t: (key: string, values?: Record<string, string>) => string,
  words?: NounWords,
): string {
  if (!item.labelNouns) return t(item.labelKey);
  return words ? t(item.labelKey, { ...words(item.labelNouns) }) : t('courts');
}

/**
 * Translate the visible sections into what the shell renders.
 *
 * `t` is `getTranslations('common.nav')` on the server. `requires` is dropped
 * on the way: the client has no use for it, and a permission name in the
 * payload is a list of what the role can do.
 */
export function toShellSections(
  sections: NavSection[],
  t: (key: string, values?: Record<string, string>) => string,
  words?: NounWords,
): ShellNavSection[] {
  return sections.map((s) => ({
    ...(s.titleKey ? { title: t(s.titleKey) } : {}),
    items: s.items.map((i) => ({
      href: i.href,
      label: navLabel(i, t, words),
      iconKey: i.iconKey,
      prefetch: i.prefetch,
    })),
  }));
}

// ═══ WHICH FRAME AN ACCOUNT WEARS (#362) ═══════════════════════════════════

/**
 * The chrome a viewer gets around every page they open, decided on the server
 * from the session and the account's landing (`playerChrome`):
 *
 *   signed-out   the public site's header and footer, and below `md` the
 *                bottom tab bar (Играй · Вход)
 *   player       the AppShell frame with the player's sidebar
 *   coach        the same frame with a coach's sidebar: a player's items until
 *                the coach module (#377) ships its own (`SIGNED_IN_NAV`)
 *   club         the AppShell frame with its CLUB's admin sidebar, on admin and
 *                public pages alike (owner, 2026-10-07): one account, one kind
 *                (#263), so a club account never sees the player sidebar
 *
 * An account that has not chosen its kind lands where #227 landed it
 * (`decideLanding`): one that lands on a club's admin wears that club's frame,
 * any other one a player's.
 */
export type PlayerChromeKind = 'signed-out' | 'player' | 'coach' | 'club';

export function playerChromeKind(
  signedIn: boolean,
  landing: Pick<LandingDecision, 'reason' | 'club'> | null | undefined,
): PlayerChromeKind {
  if (!signedIn) return 'signed-out';
  switch (landing?.reason) {
    case 'club':
    case 'club-unavailable':
      return 'club';
    case 'coach':
      return 'coach';
    case 'undecided':
      return landing.club ? 'club' : 'player';
    default:
      return 'player';
  }
}

/**
 * The modules an item waits for, read from the environment by
 * `src/lib/modules.ts`. Plain data: the server reads the flags once and the
 * client only draws what it is handed.
 */
export interface ChromeModules {
  /** Module 2, open play (#376): Игри, in the sidebar and as a tab. */
  openPlay: boolean;
  /** Module 1, messaging (#375): Съобщения, in the sidebar, and the header's messages icon. */
  messaging: boolean;
  /**
   * Module 3, coaches (#377): Треньори in the sidebar, a coach's own «Профил
   * на треньор» there and on Профил, the coaches on a venue page, and the
   * club's coaches page.
   */
  coaches: boolean;
  /**
   * Module 4, ranking (#378): a booking's result on the player's booking, and
   * the club's «Резултати».
   */
  ranking: boolean;
}

/** Every module off: what ships until a flag is switched on. */
export const MODULES_OFF: ChromeModules = {
  openPlay: false,
  messaging: false,
  coaches: false,
  ranking: false,
};

/**
 * Where each module's entry points once the module ships. Nothing is behind
 * them yet, which is why both flags default off; `nav-hrefs-resolve` fails if
 * a flag defaults on while its href has no page.
 */
export const MODULE_HREFS = {
  openPlay: '/games',
  messaging: '/messages',
  coaches: COACHES_HREF,
  // No page of its own: a result lives on its booking (#575), a player's
  // ranking on their own page (#576), and a club's leaderboard on the club's
  // page (#578). The profile is where a player finds theirs.
  ranking: '/me/profile',
} as const satisfies Record<keyof ChromeModules, string>;

/** A link in the player chrome. `labelKey` is under `common.nav`, as for the admin. */
export interface PlayerLink {
  href: string;
  labelKey: string;
  iconKey: NavIconKey;
}

/** The profile page: Профил in the sidebar and the tab bar, and the account menu's first row. */
export const PROFILE_HREF = '/me/profile';

/**
 * The account's settings (#690, owner 2026-12-22): behind the gear of the
 * profile, which is a player's stats home, as on the phone.
 */
export const PROFILE_SETTINGS_HREF = '/me/profile/settings';

/**
 * The platform's front door (#345): it redirects to the first platform page
 * the grant opens. The sidebar foot's gear links here for a holder of a live
 * grant who is not a club account (a club account's gear is its club admin);
 * every grant holder's sidebar lists the pages themselves.
 */
export const PLATFORM_HREF = '/platform';

/**
 * Where "home" is for a signed-in account: Играй, the venue index. `/`
 * redirects a signed-in visitor here (`src/app/(home)/layout.tsx`), so the
 * shells' wordmark and the platform's "Към сайта" link here directly rather
 * than through that hop.
 */
export const SIGNED_IN_HOME = PLAY_PATH;

const PLAY: PlayerLink = { href: PLAY_PATH, labelKey: 'play', iconKey: 'discover' };
const GAMES: PlayerLink = { href: MODULE_HREFS.openPlay, labelKey: 'games', iconKey: 'games' };
const BOOKINGS: PlayerLink = { href: '/me/bookings', labelKey: 'bookings', iconKey: 'bookings' };
const MESSAGES: PlayerLink = {
  href: MODULE_HREFS.messaging,
  labelKey: 'messages',
  iconKey: 'messages',
};
const PROFILE: PlayerLink = { href: PROFILE_HREF, labelKey: 'profile', iconKey: 'profile' };
/** Треньори (#547): the coaches a player can book. */
const COACHES: PlayerLink = { href: COACHES_HREF, labelKey: 'coaches', iconKey: 'coaches' };
/** A coach's own profile and its standing with the platform (#545). */
const COACH_PROFILE: PlayerLink = {
  href: COACH_PROFILE_HREF,
  labelKey: 'coachProfile',
  iconKey: 'coachProfile',
};
const SIGN_IN: PlayerLink = { href: '/login', labelKey: 'signIn', iconKey: 'signIn' };

/**
 * The public header's links, from `md` (signed out only; the tab bar carries
 * them below it). Sign-in is not one: it is the header's right-hand slot.
 */
export const PUBLIC_HEADER_LINKS: readonly PlayerLink[] = [PLAY];

/**
 * THE ITEMS EACH SIGNED-IN KIND'S SIDEBAR STARTS WITH, one list per kind.
 *
 * Игри, Съобщения and Треньори wait for their modules (#376, #375, #377). A
 * coach plays too (owner decision 3), so a coach has every item a player
 * has, and with the coaches module on, «Профил на треньор» before Профил. A CLUB account is
 * not here: its sidebar is its club's admin (`clubAdminNav`), built by
 * `clubShell`.
 */
export const SIGNED_IN_NAV: Record<'player' | 'coach', (modules: ChromeModules) => PlayerLink[]> = {
  player: (m) => [
    PLAY,
    ...(m.openPlay ? [GAMES] : []),
    ...(m.coaches ? [COACHES] : []),
    BOOKINGS,
    ...(m.messaging ? [MESSAGES] : []),
    PROFILE,
  ],
  coach: (m) => {
    const items = SIGNED_IN_NAV.player(m);
    if (!m.coaches) return items;
    const at = items.indexOf(PROFILE);
    return [...items.slice(0, at), COACH_PROFILE, ...items.slice(at)];
  },
};

/**
 * The sidebar of the player shell (the player's and the coach's frame): the
 * kind's items, then, for a holder of a live platform grant, a "Платформа"
 * section listing the platform pages that grant opens. That section is the
 * same filter the platform layout draws its own sidebar with
 * (`platformItemAllowed` over `platformNav`), so the two cannot disagree about
 * which pages a grant reaches. Hiding only: `/platform` authorises itself.
 */
export function playerShellNav(
  kind: 'player' | 'coach',
  opts: { modules?: ChromeModules; platform?: readonly PlatformCapability[] } = {},
): NavSection[] {
  const items: NavItem[] = SIGNED_IN_NAV[kind](opts.modules ?? MODULES_OFF).map((l) => ({
    ...l,
    prefetch: 'auto' as const,
  }));
  return [{ items }, ...platformSections(opts.platform ?? [])];
}

/**
 * The "Платформа" section of a signed-in sidebar: the platform pages a live
 * grant opens, by the same filter the platform layout draws its own sidebar
 * with (`platformItemAllowed` over `platformNav`), so the two cannot disagree
 * about which pages a grant reaches. Empty without a grant. Hiding only:
 * `/platform` authorises itself.
 */
export function platformSections(
  capabilities: readonly PlatformCapability[],
): NavSection<PlatformNavItem>[] {
  return visibleSections(platformNav(), (item) => platformItemAllowed(item, capabilities)).map(
    (s) => ({ ...s, titleKey: 'platform' }),
  );
}

/**
 * The bottom tab bar's tabs, below `md`. Every tab is a page.
 *
 * Signed in, the tabs are RESOLVED from the sidebar's own items, agrent's
 * pattern (#362): Играй · (Игри) · Резервации · Профил, so the bar can never
 * offer a page the sidebar does not. Съобщения and the platform stay in the
 * drawer. A CLUB account wears its admin's bar (`ClubAdminTabBar`).
 */
const TAB_HREFS: readonly string[] = [PLAY.href, GAMES.href, BOOKINGS.href, PROFILE.href];

export function playerTabs(
  kind: Exclude<PlayerChromeKind, 'club'>,
  modules: ChromeModules = MODULES_OFF,
): PlayerLink[] {
  if (kind === 'signed-out') return [PLAY, SIGN_IN];
  return SIGNED_IN_NAV[kind](modules).filter((l) => TAB_HREFS.includes(l.href));
}

/**
 * Every href the player chrome links with the modules off, for
 * `nav-hrefs-resolve`. The club's admin hrefs are `clubAdminNav`'s, which that
 * guard follows itself.
 */
export function playerChromeHrefs(): string[] {
  return [
    ...new Set([
      ...PUBLIC_HEADER_LINKS.map((l) => l.href),
      ...(['signed-out', 'player', 'coach'] as const).flatMap((k) =>
        playerTabs(k).map((t) => t.href),
      ),
      ...(['player', 'coach'] as const).flatMap((k) =>
        playerShellNav(k).flatMap((s) => s.items.map((i) => i.href)),
      ),
      PROFILE_HREF,
      PLATFORM_HREF,
      SIGNED_IN_HOME,
      clubPublicHref('sample-club'),
    ]),
  ];
}

// ═══ THE ACCOUNT, AND THE CLUB'S FRAME (#362) ══════════════════════════════

/**
 * Who is signed in, as the sidebar's foot names them (owner, 2026-10-08:
 * upstream's `SidebarContent` user block): the name, then the club for a club
 * account or the account's kind otherwise, then the role in that club or the
 * platform grant. Translated on the server; `null` lines are not drawn.
 */
export interface ShellIdentity {
  name: string;
  context: string | null;
  role: string | null;
}

/**
 * What a shell shows of the account beyond its pages (#362), decided on the
 * server, so each kind's is a fact the server already checked, never a guess
 * the client makes:
 *
 *   identity    the sidebar foot's three lines
 *   admin       the foot's gear: a club account's club admin, else the
 *               platform for a holder of a live grant, else none. An account
 *               that is both gets its club admin, and Платформа stays in its
 *               sidebar's list.
 *   publicSite  the way out of a club's or the platform's shell (#347): in the
 *               top bar from `sm`, and in the drawer below it
 *
 * The account menu (the name, Тема, Език, Профил, Изход) is the same in every
 * shell and needs nothing from here. Hiding is a courtesy, not a control:
 * `/platform` and the club admin authorise every request themselves.
 */
export interface ShellAccount {
  identity: ShellIdentity;
  admin: { href: string; label: string } | null;
  publicSite: { href: string; label: string } | null;
}

/** What the menu and the sidebar's foot call an account: its name, else its e-mail. */
export function displayName(me: { name: string | null; email: string | null }): string {
  return me.name?.trim() || me.email || '';
}

/** The role label's key in `admin.staff.role` for an account's kind. */
const KIND_LABEL_KEY = { player: 'PLAYER', coach: 'COACH' } as const;

/**
 * A PLAYER's or a COACH's account (#362): its kind under its name, and for a
 * holder of a live platform grant the grant on the third line and the gear to
 * `/platform`.
 */
export function playerAccount(
  me: { name: string | null; email: string | null },
  kind: 'player' | 'coach',
  platform: readonly PlatformCapability[],
  t: { nav: (key: string) => string; role: (key: string) => string },
): ShellAccount {
  const grant = platform.length > 0;
  return {
    identity: {
      name: displayName(me),
      context: t.role(KIND_LABEL_KEY[kind]),
      role: grant ? t.nav('platform') : null,
    },
    admin: grant ? { href: PLATFORM_HREF, label: t.nav('platform') } : null,
    publicSite: null,
  };
}

/** What `ClubAdminShell` draws for one club, decided on the server. */
export interface ClubShellData {
  sections: ShellNavSection[];
  /**
   * The top bar's messages icon (#375): the club's inbox, for a role that
   * reads it while the module is on; null otherwise.
   */
  messages: { href: string; side: { kind: 'club'; slug: string } } | null;
  /** Whether the role opens any admin page: the admin layout answers 404 when not. */
  opensAdmin: boolean;
  /** The club admin's home (`/t/{slug}/admin`), which the club's name in the top bar links to. */
  homeHref: string;
  contextName: string;
  account: ShellAccount;
}

/** The club admin's home: its settings and every page the role opens (#362). */
export function clubAdminHref(slug: string): string {
  return `/t/${slug}/admin`;
}

/**
 * THE CLUB'S FRAME, for its admin layout and for a CLUB account on any other
 * page (#362, owner 2026-10-07): one builder, so the account sees one sidebar
 * wherever it is.
 *
 * The sections are `clubAdminNav` kept to what the membership's role opens,
 * from the permissions `resolveTenantPageContext` read from the database for
 * THIS club (never the token's), translated, with no permission names left
 * in them, and the courts screen named after what the club plays on. A
 * holder of a live platform grant gets the Платформа section after them. The
 * sidebar's foot names the club and the role, and its gear opens the club
 * admin's home; the way out is the club's public page (#356).
 */
export function clubShell(
  ctx: {
    tenantSlug: string;
    tenantName: string;
    role: string;
    permissions: readonly Permission[];
  },
  opts: {
    platform: readonly PlatformCapability[];
    me: { name: string | null; email: string | null };
    /** `common.nav`. */
    t: (key: string, values?: Record<string, string>) => string;
    /** `admin.staff.role`: the membership's role, by name. */
    tRole: (key: string) => string;
    /** What the club plays on, for the courts screen's label (`clubResourceNouns`). */
    nouns?: ResourceNouns;
    /** The noun forms to name a list of several in that label (#477). */
    words?: NounWords;
    /** The modules switched on (`readModules`): Съобщения waits for its own (#375). */
    modules?: ChromeModules;
  },
): ClubShellData {
  const modules = opts.modules ?? MODULES_OFF;
  const admin = visibleSections(clubAdminNav(ctx.tenantSlug, opts.nouns, modules), (item) =>
    ctx.permissions.includes(item.requires),
  );
  const opensAdmin = admin.length > 0;
  const inbox = modules.messaging && ctx.permissions.includes('messages.club');
  return {
    sections: toShellSections([...admin, ...platformSections(opts.platform)], opts.t, opts.words),
    messages: inbox
      ? {
          href: `${clubAdminHref(ctx.tenantSlug)}/messages`,
          side: { kind: 'club', slug: ctx.tenantSlug },
        }
      : null,
    opensAdmin,
    homeHref: clubAdminHref(ctx.tenantSlug),
    contextName: ctx.tenantName,
    account: {
      identity: {
        name: displayName(opts.me),
        context: ctx.tenantName,
        role: opts.tRole(ctx.role),
      },
      admin: opensAdmin ? { href: clubAdminHref(ctx.tenantSlug), label: opts.t('admin') } : null,
      publicSite: { href: clubPublicHref(ctx.tenantSlug), label: opts.t('publicPage') },
    },
  };
}
