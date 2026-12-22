import { headerSafe } from '@/lib/email/provider';
import { resolveLocale } from '@/lib/i18n/locales';
import { translateFor } from '@/lib/i18n/server-messages';
import { OBJECTION_ADDRESS } from '@/lib/moderation/refusal';

/**
 * The two emails to the sender of a notice of illegal content (#715), as the
 * Digital Services Act asks for them:
 *
 *   received   Art. 16(4): we have the notice. Its reference, the address it
 *              is about, and what happens next.
 *   decided    Art. 16(5)–(6): what was decided, that a person decided it
 *              with no automated means, and how to object: privacy@playerz.bg
 *              for a person's second look, the regulators (КРС, КЗП), or the
 *              courts, as the terms (section 10) say.
 *
 * Neither repeats the sender's own explanation: the address could be anybody's
 * that was typed into the form, and a receipt that carried free text would
 * make the form a way to mail strangers whatever one likes. The content's
 * address is checked to be on playerz.bg before it is stored, so it is the one
 * thing from the form either email repeats.
 *
 * Plain text, in the language the form was read in.
 */

/** One line: nothing typed into the address can add a header or a line. */
const oneLine = (v: string) => v.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim();

export async function noticeReceivedEmail(
  rawLocale: unknown,
  notice: { id: string; contentUrl: string },
): Promise<{ subject: string; text: string }> {
  const locale = resolveLocale(rawLocale);
  const [subject, intro, lContent, lReference, next, footer] = await Promise.all([
    translateFor(locale, 'emails.notice.received.subject'),
    translateFor(locale, 'emails.notice.received.intro'),
    translateFor(locale, 'emails.notice.content'),
    translateFor(locale, 'emails.notice.reference'),
    translateFor(locale, 'emails.notice.received.next'),
    translateFor(locale, 'emails.notice.footer'),
  ]);
  const text = [
    intro,
    '',
    `${lContent}: ${oneLine(notice.contentUrl)}`,
    `${lReference}: ${notice.id}`,
    '',
    next,
    '',
    '—',
    footer,
  ].join('\n');
  return { subject: headerSafe(oneLine(subject)), text };
}

export async function noticeDecidedEmail(
  rawLocale: unknown,
  notice: { id: string; contentUrl: string },
  /** The content was removed or its access restricted; false: it stays. */
  removed: boolean,
): Promise<{ subject: string; text: string }> {
  const locale = resolveLocale(rawLocale);
  const [
    subject,
    intro,
    lContent,
    lReference,
    decision,
    how,
    objectTitle,
    objectUs,
    objectOthers,
    footer,
  ] = await Promise.all([
    translateFor(locale, 'emails.notice.decided.subject'),
    translateFor(locale, 'emails.notice.decided.intro'),
    translateFor(locale, 'emails.notice.content'),
    translateFor(locale, 'emails.notice.reference'),
    translateFor(locale, removed ? 'emails.notice.decided.removed' : 'emails.notice.decided.kept'),
    translateFor(locale, 'emails.notice.decided.how'),
    translateFor(locale, 'emails.notice.decided.objectTitle'),
    translateFor(locale, 'emails.notice.decided.objectUs', { email: OBJECTION_ADDRESS }),
    translateFor(locale, 'emails.notice.decided.objectOthers'),
    translateFor(locale, 'emails.notice.footer'),
  ]);
  const text = [
    intro,
    '',
    `${lContent}: ${oneLine(notice.contentUrl)}`,
    `${lReference}: ${notice.id}`,
    '',
    decision,
    how,
    '',
    objectTitle,
    `- ${objectUs}`,
    `- ${objectOthers}`,
    '',
    '—',
    footer,
  ].join('\n');
  return { subject: headerSafe(oneLine(subject)), text };
}
