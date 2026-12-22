import { getLocale, getTranslations } from 'next-intl/server';

import { PageBreadcrumbs } from '@/components/layout/PageBreadcrumbs';
import { Heading, TextLink } from '@/components/ui/typography';
import { DEFAULT_LOCALE, isLocale } from '@/lib/i18n/locales';
import { legalHrefs } from '@/lib/legal/texts';
import { ILLEGAL_CONTENT_NOTICE_HREF, NOTICE_LIMITS } from '@/lib/moderation/illegal-content';
import { OBJECTION_ADDRESS } from '@/lib/moderation/refusal';

import { NoticeForm } from './NoticeForm';

export async function generateMetadata() {
  const t = await getTranslations('notice');
  return {
    title: t('metaTitle'),
    description: t('metaDescription'),
    alternates: { canonical: ILLEGAL_CONTENT_NOTICE_HREF },
  };
}

const P = 'text-content-default leading-relaxed';

/**
 * /report (#715): a notice of illegal content on playerz.bg, from anyone,
 * with or without an account — the Digital Services Act's notice-and-action
 * route (Regulation (EU) 2022/2065, Art. 16). Linked from the footer, the
 * profile's legal links and the in-app report dialogs.
 *
 * The page says what a notice needs, what happens to it (a moderator, a
 * receipt, the decision) and the other way in, the email address the terms
 * name; the form does the rest. `?url=` fills in the address when a link
 * already knows where the content is; it is only a starting value, checked
 * on the server like anything typed.
 *
 * The page is public (the guard's `allow` default, as /terms and /privacy
 * are): it reads no session and sends the notice through a Server Action,
 * not an API route.
 */
export default async function ReportIllegalContentPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [t, locale, sp] = await Promise.all([getTranslations('notice'), getLocale(), searchParams]);
  const legal = await legalHrefs(isLocale(locale) ? locale : DEFAULT_LOCALE);
  const url = typeof sp.url === 'string' ? sp.url.slice(0, NOTICE_LIMITS.contentUrl) : '';

  return (
    <>
      {/* One crumb, the page itself: the top bar shows it from md. */}
      <PageBreadcrumbs items={[{ label: t('title') }]} className="hidden" />
      <article
        className="in-shell:p-0 gap-section mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 py-8 md:px-6 md:py-12"
        data-testid="notice-page"
      >
        <div className="gap-compact flex flex-col">
          <Heading level={1}>{t('title')}</Heading>
          <p className={P}>{t('lead')}</p>
          <p className={P}>{t('inApp')}</p>
          <p className={P}>{t('next')}</p>
          <p className={P} data-testid="notice-email-route">
            {t.rich('byEmail', {
              email: OBJECTION_ADDRESS,
              link: (chunks) => (
                <TextLink tone="link" href={`mailto:${OBJECTION_ADDRESS}`}>
                  {chunks}
                </TextLink>
              ),
            })}
          </p>
          {legal.terms ? (
            <p>
              <TextLink tone="link" href={legal.terms} data-testid="notice-terms">
                {t('terms')}
              </TextLink>
            </p>
          ) : null}
        </div>

        <NoticeForm initialUrl={url} privacyHref={legal.privacy} />
      </article>
    </>
  );
}
