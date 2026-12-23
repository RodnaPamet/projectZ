import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import ReportIllegalContentPage, { generateMetadata } from '@/app/(public)/report/page';

import { enMessages, messages, withIntl } from '../helpers/intl';
import { resolveServerTree } from '../helpers/server-tree';

/**
 * /report (#715): a notice of illegal content, from anyone, with or without an
 * account (DSA Art. 16). The real page and form with the real catalogues; the
 * Server Action is mocked, so this pins what the form SENDS and how it shows
 * the server's answers. The back end has its own integration test.
 */

let locale: 'bg' | 'en' = 'bg';
jest.mock('next-intl/server', () => {
  const { createTranslator } = jest.requireActual('next-intl');
  return {
    getLocale: async () => locale,
    getTranslations: async (namespace: string) =>
      createTranslator({
        locale,
        messages:
          locale === 'en' ? require('../../messages/en.json') : require('../../messages/bg.json'),
        namespace,
      }),
  };
});

let legal: { privacy: string | null; terms: string | null; cookies: string | null } = {
  privacy: '/privacy',
  terms: '/terms',
  cookies: null,
};
jest.mock('@/lib/legal/texts', () => ({
  legalHrefs: async () => legal,
}));

const submitNoticeAction = jest.fn();
jest.mock('@/app/(public)/report/actions', () => ({
  submitNoticeAction: (...a: unknown[]) => submitNoticeAction(...a),
}));

const f = messages.notice.form;

beforeEach(() => {
  locale = 'bg';
  legal = { privacy: '/privacy', terms: '/terms', cookies: null };
  submitNoticeAction.mockReset();
});

async function renderPage(query: Record<string, string> = {}) {
  const page = await ReportIllegalContentPage({ searchParams: Promise.resolve(query) });
  return render(withIntl(await resolveServerTree(page), locale));
}

async function fill(opts: { category?: string; contact?: boolean; goodFaith?: boolean } = {}) {
  const user = userEvent.setup();
  const form = within(screen.getByTestId('notice-form'));
  await user.type(
    form.getByLabelText(new RegExp(`^${f.contentUrl}`)),
    'https://playerz.bg/clubs/demo',
  );
  await user.click(screen.getByTestId(`notice-category-${opts.category ?? 'privacy'}`));
  await user.type(form.getByLabelText(new RegExp(`^${f.explanation}`)), 'Моя снимка без съгласие.');
  if (opts.contact !== false) {
    await user.type(form.getByLabelText(new RegExp(`^${f.name}`)), 'Мария');
    await user.type(form.getByLabelText(new RegExp(`^${f.email}`)), 'maria@example.test');
  }
  if (opts.goodFaith !== false) await user.click(screen.getByTestId('notice-good-faith'));
  return user;
}

describe('/report', () => {
  it('says what a notice needs, how to send it by email instead, and links the terms', async () => {
    await renderPage();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(messages.notice.title);
    expect(screen.getByTestId('notice-page')).toHaveTextContent(messages.notice.lead);
    const email = screen.getByTestId('notice-email-route');
    expect(within(email).getByRole('link')).toHaveAttribute('href', 'mailto:privacy@playerz.bg');
    expect(screen.getByTestId('notice-terms')).toHaveAttribute('href', '/terms');
    // Every kind the server accepts is offered.
    for (const label of Object.values(f.categories)) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
    // The two controls outside FormField are marked required like the rest.
    expect(screen.getByLabelText(new RegExp(`^${f.goodFaith}`))).toHaveAttribute(
      'aria-required',
      'true',
    );
    expect(screen.getByRole('radiogroup')).toHaveAttribute('aria-required', 'true');
    expect(screen.getByTestId('notice-privacy')).toHaveTextContent(f.privacyNoLink);
    expect(within(screen.getByTestId('notice-privacy')).getByRole('link')).toHaveAttribute(
      'href',
      '/privacy',
    );
  });

  it('posts every field the Act asks for, the honeypot empty, and gives the reference', async () => {
    submitNoticeAction.mockResolvedValue({ ok: true, reference: 'cabc123', receipt: true });
    await renderPage();
    const user = await fill();
    await user.click(screen.getByRole('button', { name: f.submit }));

    const success = await screen.findByTestId('notice-success');
    expect(success).toHaveTextContent('cabc123');
    // The form, and the button that had focus, are gone: focus goes to the answer.
    expect(success).toHaveFocus();
    expect(success).toHaveTextContent(f.success.receipt);
    const form = submitNoticeAction.mock.calls[0]![1] as FormData;
    expect(Object.fromEntries(form.entries())).toEqual({
      contentUrl: 'https://playerz.bg/clubs/demo',
      category: 'privacy',
      explanation: 'Моя снимка без съгласие.',
      name: 'Мария',
      email: 'maria@example.test',
      goodFaith: 'on',
      website: '',
    });
  });

  it('without the statement of good faith, the form sends none, and shows the server’s word', async () => {
    submitNoticeAction.mockResolvedValue({
      ok: false,
      code: 'invalid',
      fieldErrors: { goodFaith: 'goodFaith', contentUrl: 'url' },
    });
    await renderPage();
    const user = await fill({ goodFaith: false });
    await user.click(screen.getByRole('button', { name: f.submit }));

    expect(await screen.findByText(f.errors.goodFaith)).toBeInTheDocument();
    expect(screen.getByText(f.errors.url)).toBeInTheDocument();
    expect(screen.getByTestId('notice-good-faith')).toHaveAttribute('aria-invalid', 'true');
    const form = submitNoticeAction.mock.calls[0]![1] as FormData;
    expect(form.has('goodFaith')).toBe(false);
    // What the person typed is still there.
    expect(screen.getByLabelText(new RegExp(`^${f.name}`))).toHaveValue('Мария');
  });

  it('for child sexual abuse material the name and email are optional, and it says so', async () => {
    submitNoticeAction.mockResolvedValue({ ok: true, reference: 'cxyz', receipt: false });
    await renderPage();
    expect(screen.getByTestId('notice-contact-hint')).toHaveTextContent(f.contactWhy);
    const user = await fill({ category: 'csam', contact: false });
    expect(screen.getByTestId('notice-contact-hint')).toHaveTextContent(f.contactOptional);
    await user.click(screen.getByRole('button', { name: f.submit }));
    expect(await screen.findByTestId('notice-success')).toHaveTextContent(f.success.noReceipt);
  });

  it('a missing kind marks the group invalid', async () => {
    submitNoticeAction.mockResolvedValue({
      ok: false,
      code: 'invalid',
      fieldErrors: { category: 'required' },
    });
    await renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: f.submit }));
    expect(await screen.findByText(f.errors.required)).toBeInTheDocument();
    expect(screen.getByRole('radiogroup')).toHaveAttribute('aria-invalid', 'true');
  });

  it('says so when the sender is rate-limited, and when the page is stale', async () => {
    submitNoticeAction.mockResolvedValueOnce({ ok: false, code: 'rateLimited' });
    await renderPage();
    const user = await fill();
    await user.click(screen.getByRole('button', { name: f.submit }));
    expect(await screen.findByTestId('notice-error')).toHaveTextContent(f.errors.rateLimited);

    // The per-address limit is a day's: it does not say "in an hour".
    submitNoticeAction.mockResolvedValueOnce({ ok: false, code: 'rateLimitedAddress' });
    await user.click(screen.getByRole('button', { name: f.submit }));
    expect(await screen.findByText(f.errors.rateLimitedAddress)).toBeInTheDocument();

    submitNoticeAction.mockRejectedValueOnce(new Error('UnrecognizedActionError'));
    await user.click(screen.getByRole('button', { name: f.submit }));
    expect(await screen.findByText(f.errors.unavailable)).toBeInTheDocument();
  });

  it('?url= fills in where the content is', async () => {
    await renderPage({ url: 'https://playerz.bg/games/g1' });
    expect(screen.getByLabelText(new RegExp(`^${f.contentUrl}`))).toHaveValue(
      'https://playerz.bg/games/g1',
    );
  });

  it('with no privacy text yet, the line has no link to a 404', async () => {
    legal = { privacy: null, terms: null, cookies: null };
    await renderPage();
    expect(within(screen.getByTestId('notice-privacy')).queryByRole('link')).toBeNull();
    expect(screen.queryByTestId('notice-terms')).toBeNull();
  });

  it('in English, for an English reader', async () => {
    locale = 'en';
    await renderPage();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(enMessages.notice.title);
    expect(screen.getByRole('button', { name: enMessages.notice.form.submit })).toBeInTheDocument();
  });

  it('its own title and a canonical address', async () => {
    expect(await generateMetadata()).toEqual({
      title: messages.notice.metaTitle,
      description: messages.notice.metaDescription,
      alternates: { canonical: '/report' },
    });
  });
});
