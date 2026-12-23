'use client';

import { useActionState, useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';

import type { NoticeField, NoticeResult } from '@/app-layer/usecases/illegal-content-notices';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FormError } from '@/components/ui/form-error';
import { FormField } from '@/components/ui/form-field';
import { InlineNotice } from '@/components/ui/inline-notice';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { RequiredMarker } from '@/components/ui/required-marker';
import { Textarea } from '@/components/ui/textarea';
import { Caption, TextLink } from '@/components/ui/typography';
import {
  ANONYMOUS_NOTICE_CATEGORY,
  NOTICE_CATEGORIES,
  NOTICE_LIMITS,
  type NoticeCategory,
} from '@/lib/moderation/illegal-content';

import { submitNoticeAction } from './actions';

/**
 * The notice form (#715): illegal content on playerz.bg, reported by anyone,
 * with or without an account (DSA Art. 16). Vendored fields, a Server Action.
 *
 * Everything is decided on the server (`submitIllegalContentNotice`); this
 * only shows its answer in the visitor's language. Field errors come back as
 * codes and are worded here from `notice.form.errors.*`. The fields hold their
 * own values, so a refused form keeps what the person typed, and a call that
 * throws (a deploy between load and submit) says "reload", as the landing
 * page's contact form does.
 *
 * The kind and the statement of good faith are vendored Radix controls, which
 * post nothing of their own here: a hidden input carries each, so the action
 * reads plain strings.
 *
 * For child sexual abuse material the Act lets the sender stay anonymous, so
 * the name and the email stop being required when that kind is picked, and
 * the form says why.
 *
 * The kind and the statement sit outside `FormField`, so they carry its
 * accessibility by hand: the marker, `aria-required`, `aria-invalid`. The
 * answer replaces the form, so focus moves to it: a live region mounted with
 * its text is often not read, and focus would be left on a button that is
 * gone.
 */

type State = NoticeResult | { ok: false; code: 'unavailable' } | null;

async function submit(_previous: State, form: FormData): Promise<State> {
  try {
    return await submitNoticeAction(null, form);
  } catch {
    return { ok: false, code: 'unavailable' };
  }
}

type TextField = 'contentUrl' | 'explanation' | 'name' | 'email';

export function NoticeForm({
  initialUrl,
  privacyHref,
}: {
  /** `?url=` from a link that already knows where the content is. */
  initialUrl: string;
  /** Null until the privacy policy exists in this language (#370). */
  privacyHref: string | null;
}) {
  const t = useTranslations('notice.form');
  const ids = useId();
  const [state, action, pending] = useActionState<State, FormData>(submit, null);
  const [values, setValues] = useState<Record<TextField, string>>({
    contentUrl: initialUrl,
    explanation: '',
    name: '',
    email: '',
  });
  const [category, setCategory] = useState<NoticeCategory | ''>('');
  const [goodFaith, setGoodFaith] = useState(false);
  const successRef = useRef<HTMLDivElement>(null);
  const succeeded = state?.ok === true;
  useEffect(() => {
    if (succeeded) successRef.current?.focus();
  }, [succeeded]);

  if (state?.ok) {
    return (
      <div
        ref={successRef}
        tabIndex={-1}
        role="status"
        className="focus:outline-none"
        data-testid="notice-success"
      >
        <InlineNotice variant="success" title={t('success.title')}>
          <p>{t('success.reference', { reference: state.reference })}</p>
          <p>{state.receipt ? t('success.receipt') : t('success.noReceipt')}</p>
        </InlineNotice>
      </div>
    );
  }

  const fieldErrors = state && !state.ok && state.code === 'invalid' ? state.fieldErrors : {};
  const errorOf = (f: NoticeField) => {
    const code = fieldErrors[f];
    return code ? t(`errors.${code}`) : undefined;
  };
  const formError =
    state && !state.ok && state.code !== 'invalid' ? t(`errors.${state.code}`) : null;
  const bind = (f: TextField) => ({
    name: f,
    value: values[f],
    onChange: (e: { target: { value: string } }) =>
      setValues((v) => ({ ...v, [f]: e.target.value })),
  });
  const anonymous = category === ANONYMOUS_NOTICE_CATEGORY;
  const categoryError = errorOf('category');
  const goodFaithError = errorOf('goodFaith');

  return (
    <form action={action} noValidate className="flex flex-col gap-5" data-testid="notice-form">
      {formError && (
        <InlineNotice variant="error" data-testid="notice-error">
          {formError}
        </InlineNotice>
      )}

      <FormField
        label={t('contentUrl')}
        description={t('contentUrlHint')}
        error={errorOf('contentUrl')}
        required
      >
        <Input
          {...bind('contentUrl')}
          type="url"
          inputMode="url"
          autoComplete="off"
          maxLength={NOTICE_LIMITS.contentUrl}
        />
      </FormField>

      <fieldset
        className="flex flex-col gap-2"
        aria-describedby={categoryError ? `${ids}-category-error` : undefined}
      >
        <legend id={`${ids}-category`} className="text-content-default mb-1 text-sm font-medium">
          {t('category')}
          <RequiredMarker />
        </legend>
        <RadioGroup
          value={category}
          onValueChange={(v) => setCategory(v as NoticeCategory)}
          aria-labelledby={`${ids}-category`}
          aria-required
          aria-invalid={categoryError ? true : undefined}
          className="grid gap-x-4 gap-y-1 sm:grid-cols-2"
        >
          {NOTICE_CATEGORIES.map((c) => (
            <div key={c} className="flex min-h-11 items-center gap-2">
              <RadioGroupItem
                value={c}
                id={`${ids}-${c}`}
                invalid={!!categoryError}
                data-testid={`notice-category-${c}`}
              />
              <Label htmlFor={`${ids}-${c}`} className="cursor-pointer">
                {t(`categories.${c}`)}
              </Label>
            </div>
          ))}
        </RadioGroup>
        <input type="hidden" name="category" value={category} />
        <FormError id={`${ids}-category-error`}>{categoryError}</FormError>
      </fieldset>

      <FormField
        label={t('explanation')}
        description={t('explanationHint')}
        error={errorOf('explanation')}
        required
      >
        <Textarea {...bind('explanation')} rows={6} maxLength={NOTICE_LIMITS.explanation} />
      </FormField>

      <div className="flex flex-col gap-2">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t('name')} error={errorOf('name')} required={!anonymous}>
            <Input {...bind('name')} autoComplete="name" maxLength={NOTICE_LIMITS.name} />
          </FormField>
          <FormField label={t('email')} error={errorOf('email')} required={!anonymous}>
            <Input
              {...bind('email')}
              type="email"
              autoComplete="email"
              maxLength={NOTICE_LIMITS.email}
            />
          </FormField>
        </div>
        <Caption data-testid="notice-contact-hint">
          {anonymous ? t('contactOptional') : t('contactWhy')}
        </Caption>
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-start gap-2">
          <Checkbox
            id={`${ids}-good-faith`}
            checked={goodFaith}
            onCheckedChange={(v) => setGoodFaith(v === true)}
            aria-required
            aria-invalid={goodFaithError ? true : undefined}
            aria-describedby={goodFaithError ? `${ids}-good-faith-error` : undefined}
            className="mt-0.5"
            data-testid="notice-good-faith"
          />
          <Label htmlFor={`${ids}-good-faith`} className="cursor-pointer leading-snug">
            {t('goodFaith')}
            <RequiredMarker />
          </Label>
        </div>
        {goodFaith ? <input type="hidden" name="goodFaith" value="on" /> : null}
        <FormError id={`${ids}-good-faith-error`}>{goodFaithError}</FormError>
      </div>

      {/* The honeypot. Not `display: none`, which some bots skip. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          {t('honeypot')}
          <input type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
        </label>
      </div>

      <Caption data-testid="notice-privacy">
        {privacyHref
          ? t.rich('privacy', {
              link: (chunks) => (
                <TextLink tone="link" href={privacyHref}>
                  {chunks}
                </TextLink>
              ),
            })
          : t('privacyNoLink')}
      </Caption>

      <div>
        <Button
          type="submit"
          size="lg"
          loading={pending}
          disabled={pending}
          data-testid="notice-submit"
        >
          {pending ? t('sending') : t('submit')}
        </Button>
      </div>
    </form>
  );
}
