import { headerSafe } from '@/lib/email/provider';
import { resolveLocale } from '@/lib/i18n/locales';
import { translateFor } from '@/lib/i18n/server-messages';
import { OBJECTION_ADDRESS } from '@/lib/moderation/refusal';

/**
 * The two emails to the sender of a notice of illegal content (#715), as the
 * Digital Services Act asks for them:
 *
 *   received   Art. 16(4): we have the notice. Its reference and what
 *              happens next.
 *   decided    Art. 16(5)–(6): what was decided, that a person decided it
 *              with no automated means, and how to object: privacy@playerz.bg
 *              for a person's second look, the regulators (КРС, КЗП), or the
 *              courts, as the terms (section 10) say.
 *
 * Neither repeats ANYTHING typed into the form, only the notice's reference
 * (our id, shown on the form's answer too). The recipient's address could be
 * anybody's that was typed in, and a receipt that carried free text would make
 * the form a way to send strangers a playerz.bg email saying whatever one
 * likes. That includes the content's address: only its host is checked to be
 * playerz.bg, and its path, query and fragment are up to 2048 characters of
 * the sender's own words ("/your-account-is-locked-call-…"). The sender knows
 * which page they reported; the moderator sees the address in the queue.
 *
 * Plain text, in the language the form was read in.
 */

/** One line: a header cannot be split by a translation either. */
const oneLine = (v: string) => v.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim();

export async function noticeReceivedEmail(
  rawLocale: unknown,
  notice: { id: string },
): Promise<{ subject: string; text: string }> {
  const locale = resolveLocale(rawLocale);
  const [subject, intro, lReference, next, footer] = await Promise.all([
    translateFor(locale, 'emails.notice.received.subject'),
    translateFor(locale, 'emails.notice.received.intro'),
    translateFor(locale, 'emails.notice.reference'),
    translateFor(locale, 'emails.notice.received.next'),
    translateFor(locale, 'emails.notice.footer'),
  ]);
  const text = [intro, '', `${lReference}: ${notice.id}`, '', next, '', '—', footer].join('\n');
  return { subject: headerSafe(oneLine(subject)), text };
}

export async function noticeDecidedEmail(
  rawLocale: unknown,
  notice: { id: string },
  /** The content was removed or its access restricted; false: it stays. */
  removed: boolean,
): Promise<{ subject: string; text: string }> {
  const locale = resolveLocale(rawLocale);
  const [subject, intro, lReference, decision, how, objectTitle, objectUs, objectOthers, footer] =
    await Promise.all([
      translateFor(locale, 'emails.notice.decided.subject'),
      translateFor(locale, 'emails.notice.decided.intro'),
      translateFor(locale, 'emails.notice.reference'),
      translateFor(
        locale,
        removed ? 'emails.notice.decided.removed' : 'emails.notice.decided.kept',
      ),
      translateFor(locale, 'emails.notice.decided.how'),
      translateFor(locale, 'emails.notice.decided.objectTitle'),
      translateFor(locale, 'emails.notice.decided.objectUs', { email: OBJECTION_ADDRESS }),
      translateFor(locale, 'emails.notice.decided.objectOthers'),
      translateFor(locale, 'emails.notice.footer'),
    ]);
  const text = [
    intro,
    '',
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
