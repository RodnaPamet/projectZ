'use server';

import { headers } from 'next/headers';
import { getLocale } from 'next-intl/server';

import {
  submitIllegalContentNotice,
  type NoticeResult,
} from '@/app-layer/usecases/illegal-content-notices';
import { getClientIp } from '@/lib/security/rate-limit-middleware';

/**
 * The public notice form at /report (#715): illegal content, reported by
 * anyone, with or without an account (DSA Art. 16). Anonymous by design: the
 * Act gives the route to everybody, and a signed-in sender is treated exactly
 * like one who is not.
 *
 * What stands in for a permission is in `submitIllegalContentNotice`: zod on
 * every field, the content's address on playerz.bg, a honeypot, a per-IP and a
 * per-address rate limit (each a keyed hash, never stored), and a receipt that
 * repeats nothing the sender wrote (`server-actions-authorise` lists this file
 * and says so).
 *
 * Only the named fields are read, as strings; the statement of good faith is
 * a checkbox, so it arrives as "on" or not at all.
 */
export async function submitNoticeAction(
  _previous: NoticeResult | null,
  form: FormData,
): Promise<NoticeResult> {
  const field = (name: string) => {
    const v = form.get(name);
    return typeof v === 'string' ? v : undefined;
  };

  const [h, locale] = await Promise.all([headers(), getLocale()]);

  return submitIllegalContentNotice(
    {
      contentUrl: field('contentUrl'),
      category: field('category'),
      explanation: field('explanation'),
      name: field('name'),
      email: field('email'),
      goodFaith: field('goodFaith') === 'on',
      website: field('website'),
    },
    { clientIp: getClientIp(new Request('http://notice.invalid', { headers: h })), locale },
  );
}
