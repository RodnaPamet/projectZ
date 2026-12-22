/**
 * Notices of illegal content (#715): what the public form at /report asks,
 * as data. A module of its own, with no imports, so the form, the queue and
 * the server read the same list and the same limits.
 *
 * The Digital Services Act (Regulation (EU) 2022/2065) Art. 16(2) says what
 * a notice carries: where the content is, why the sender says it is illegal,
 * the sender's name and email, and a statement of good faith. The name and
 * the email may be left out for one kind alone, child sexual abuse material
 * (the offences in Arts. 3–7 of Directive 2011/93/EU), so that kind is
 * `csam` here and the form says the two fields are optional for it.
 */

/** Where the form lives. The footer, the profile and the report dialogs link here. */
export const ILLEGAL_CONTENT_NOTICE_HREF = '/report';

/**
 * The kinds of illegal content a sender can pick. The table's CHECK
 * (`illegal_content_notice_category`, P100) holds the same list; add to both.
 */
export const NOTICE_CATEGORIES = [
  'csam',
  'terrorism',
  'hate',
  'violence',
  'privacy',
  'intellectualProperty',
  'fraud',
  'other',
] as const;
export type NoticeCategory = (typeof NOTICE_CATEGORIES)[number];

/** The one kind a sender may report without a name or an email (Art. 16(2)(c)). */
export const ANONYMOUS_NOTICE_CATEGORY: NoticeCategory = 'csam';

export const NOTICE_LIMITS = {
  contentUrl: 2048,
  explanationMin: 10,
  explanation: 5000,
  name: 120,
  email: 254,
} as const;

/**
 * Where the content must be: on playerz.bg, or on the host this deployment
 * serves (a staging host, or localhost in development). Anything else is not
 * ours to act on, and a notice about it goes nowhere useful.
 */
export function isOurContentUrl(value: string, siteHost: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
  // Credentials in a URL are never a page of ours, and they hide the host.
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return host === 'playerz.bg' || host.endsWith('.playerz.bg') || host === siteHost.toLowerCase();
}
