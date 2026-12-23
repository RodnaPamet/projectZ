'use client';

import { startTransition, useActionState, useId, useState } from 'react';
import { useTranslations } from 'next-intl';

import type { ClubInfo } from '@/app-layer/usecases/club-info';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { InlineNotice } from '@/components/ui/inline-notice';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Caption, Heading } from '@/components/ui/typography';
import { allSports } from '@/lib/sports/registry';
import {
  HOURS_STEP_MINUTES,
  VENUE_AMENITIES,
  WEEK_MONDAY_FIRST,
  type OpeningDay,
} from '@/lib/venues/facilities';

import {
  saveClubDescriptionAction,
  saveClubSportsAction,
  saveVenueInfoAction,
  type InfoActionResult,
} from './actions';

/** Every sport, in the order the court form lists them. */
const SPORT_KEYS: readonly string[] = allSports().map((s) => s.key);

/**
 * «Информация» (#530): what the club says about itself and about each venue
 * on their public pages, and the sports it offers (#724). One card for the
 * club's text, one for its sports, one per venue; each saves on its own,
 * through an action that authorises itself (`admin.venue_manage`).
 *
 * A venue's card also carries its opening hours and amenities (#667): a row
 * per day, Monday first, switched on for a day it opens with its from–to; and
 * a tick per amenity. One «Запазване» saves the whole card.
 *
 * That card submits through `onSubmit`, not `action`: React resets a form
 * after an action submit, and Radix's Checkbox and Switch answer a reset by
 * going back to the value they first mounted with. The club's ticks and days
 * would snap back after every save (and every refusal), and the next save
 * would quietly write the old week. The week and the ticks are keyed on what
 * is stored instead, so they start again from the saved values once the page
 * comes back revalidated.
 *
 * The name and the address are not here: the operator sets them, because they
 * feed the public address, the map and the search.
 */
export function InfoBoard({
  slug,
  info,
  maxDescription,
}: {
  slug: string;
  info: ClubInfo;
  maxDescription: number;
}) {
  const t = useTranslations('admin.photos.info');

  return (
    <section className="gap-default mb-section grid" aria-labelledby="club-info-title">
      <Heading level={2} id="club-info-title">
        {t('title')}
      </Heading>
      <ClubCard slug={slug} description={info.description} max={maxDescription} />
      <SportsCard slug={slug} sports={info.sports} />
      {info.venues.map((v) => (
        <VenueCard key={v.id} slug={slug} venue={v} max={maxDescription} />
      ))}
    </section>
  );
}

function Outcome({ state, pending }: { state: InfoActionResult | null; pending: boolean }) {
  const t = useTranslations('admin.photos.info');
  if (!state || pending) return null;
  return state.ok ? (
    <InlineNotice variant="success" data-info-saved>
      {t('saved')}
    </InlineNotice>
  ) : (
    <InlineNotice variant="error" data-info-error>
      {t(`error.${state.error}`)}
    </InlineNotice>
  );
}

function ClubCard({
  slug,
  description,
  max,
}: {
  slug: string;
  description: string | null;
  max: number;
}) {
  const t = useTranslations('admin.photos.info');
  const ids = useId();
  const [state, save, pending] = useActionState(saveClubDescriptionAction.bind(null, slug), null);

  return (
    <Card density="compact" elevation="flat" className="bg-bg-default" data-info-club>
      <form
        className="gap-compact grid"
        onSubmit={(e) => {
          // As the venue's card: a reset after a refusal would throw away
          // the text the club just wrote.
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          startTransition(() => save(data));
        }}
      >
        <FormField label={t('club.label')} description={t('club.hint', { max })}>
          <Textarea
            id={`${ids}-club`}
            name="description"
            rows={4}
            defaultValue={description ?? ''}
            maxLength={max}
          />
        </FormField>
        <Outcome state={state} pending={pending} />
        <div>
          <Button type="submit" variant="secondary" loading={pending}>
            {t('save')}
          </Button>
        </div>
      </form>
    </Card>
  );
}

/**
 * The club's sports (#724): a checkbox per sport, posted as one `sports` entry
 * each, as the pricing screen's days are. Its admin names the club's places
 * by them until it has a court (`clubPlaceNouns`); none chosen is refused.
 */
function SportsCard({ slug, sports }: { slug: string; sports: readonly string[] }) {
  const t = useTranslations('admin.photos.info');
  const tSport = useTranslations('sports');
  const ids = useId();
  const [chosen, setChosen] = useState<readonly string[]>(sports);
  const [state, save, pending] = useActionState(saveClubSportsAction.bind(null, slug), null);

  const toggle = (key: string, on: boolean) =>
    setChosen((now) => SPORT_KEYS.filter((k) => (k === key ? on : now.includes(k))));

  return (
    <Card density="compact" elevation="flat" className="bg-bg-default" data-info-sports>
      <form action={save} className="gap-compact grid">
        <fieldset className="min-w-0">
          <legend className="text-content-emphasis text-sm leading-none font-medium tracking-[-0.005em]">
            {t('sports.label')}
          </legend>
          <p className="text-content-muted mt-1.5 text-sm">{t('sports.hint')}</p>
          <div className="gap-tight mt-3 grid grid-cols-2 sm:grid-cols-3">
            {SPORT_KEYS.map((key) => (
              <div key={key} className="flex min-w-0 items-center gap-2">
                <Checkbox
                  id={`${ids}-${key}`}
                  checked={chosen.includes(key)}
                  onCheckedChange={(on) => toggle(key, on === true)}
                />
                <Label htmlFor={`${ids}-${key}`} className="min-w-0 py-1.5 leading-tight">
                  {tSport(key)}
                </Label>
              </div>
            ))}
          </div>
        </fieldset>
        {chosen.map((key) => (
          <input key={key} type="hidden" name="sports" value={key} />
        ))}
        <Outcome state={state} pending={pending} />
        <div>
          <Button type="submit" variant="secondary" loading={pending}>
            {t('save')}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function VenueCard({
  slug,
  venue,
  max,
}: {
  slug: string;
  venue: ClubInfo['venues'][number];
  max: number;
}) {
  const t = useTranslations('admin.photos.info');
  const ids = useId();
  const [state, save, pending] = useActionState(
    saveVenueInfoAction.bind(null, slug, venue.id),
    null,
  );

  return (
    <Card density="compact" elevation="flat" className="bg-bg-default" data-info-venue={venue.id}>
      <form
        className="gap-compact grid"
        onSubmit={(e) => {
          // Not `action={save}`: see the note on `InfoBoard` about the reset.
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          startTransition(() => save(data));
        }}
      >
        <Heading level={3}>{venue.name}</Heading>
        <FormField label={t('venue.description')} description={t('venue.hint', { max })}>
          <Textarea
            id={`${ids}-description`}
            name="description"
            rows={4}
            defaultValue={venue.description ?? ''}
            maxLength={max}
          />
        </FormField>
        <FormField label={t('venue.phone')} description={t('venue.phoneHint')}>
          <Input
            id={`${ids}-phone`}
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="off"
            defaultValue={venue.phone ?? ''}
            maxLength={40}
          />
        </FormField>
        {/* Tells the action this form carries the week (see `facilitiesFromForm`). */}
        <input type="hidden" name="facilities" value="1" />
        <HoursFields key={JSON.stringify(venue.hours)} hours={venue.hours} />
        <AmenityFields key={venue.amenities.join()} ticked={venue.amenities} />
        <Outcome state={state} pending={pending} />
        <div>
          <Button type="submit" variant="secondary" loading={pending}>
            {t('save')}
          </Button>
        </div>
      </form>
    </Card>
  );
}

/** What a day the venue does not open yet starts with, once switched on. */
const NEW_DAY = { open: '09:00', close: '21:00' };

/**
 * The week (#667), Monday first. A day switched off is closed, and its times
 * are not sent (a disabled field is not part of the form). The times are the
 * browser's own time field, on the quarter hour; `24:00` cannot be typed
 * there, so "open until midnight" is 00:00 in the closing field, which
 * `readOpeningHours` reads as the end of the day.
 */
function HoursFields({ hours }: { hours: OpeningDay[] }) {
  const t = useTranslations('admin.photos.info');
  const tDay = useTranslations('common.calendar.weekday');
  const ids = useId();
  const [open, setOpen] = useState(() => new Set(hours.map((h) => h.dayOfWeek)));

  return (
    <fieldset className="grid gap-1" data-info-hours>
      <legend className="text-content-default text-sm font-medium">{t('venue.hours')}</legend>
      <Caption>{t('venue.hoursHint')}</Caption>
      <ul className="divide-border-subtle divide-y">
        {WEEK_MONDAY_FIRST.map((d) => {
          const day = tDay(String(d) as never);
          const stored = hours.find((h) => h.dayOfWeek === d) ?? NEW_DAY;
          const isOpen = open.has(d);
          return (
            <li
              key={d}
              className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-1"
              data-info-day={d}
            >
              <span className="flex items-center gap-2">
                <Switch
                  id={`${ids}-open-${d}`}
                  name={`open-${d}`}
                  checked={isOpen}
                  onCheckedChange={(on) =>
                    setOpen((cur) => {
                      const next = new Set(cur);
                      if (on) next.add(d);
                      else next.delete(d);
                      return next;
                    })
                  }
                />
                <Label htmlFor={`${ids}-open-${d}`} className="w-28 cursor-pointer">
                  {day}
                </Label>
              </span>
              {isOpen ? (
                // From and to stay on one line; each gets a box of its own,
                // as the coach's hours do.
                <span className="flex items-center gap-2">
                  <span className="w-28 shrink-0">
                    <Input
                      type="time"
                      step={HOURS_STEP_MINUTES * 60}
                      name={`from-${d}`}
                      defaultValue={stored.open}
                      required
                      aria-label={t('venue.from', { day })}
                    />
                  </span>
                  <span aria-hidden="true">–</span>
                  <span className="w-28 shrink-0">
                    <Input
                      type="time"
                      step={HOURS_STEP_MINUTES * 60}
                      name={`to-${d}`}
                      // The time field has no 24:00: midnight shows as 00:00.
                      defaultValue={stored.close === '24:00' ? '00:00' : stored.close}
                      required
                      aria-label={t('venue.to', { day })}
                    />
                  </span>
                </span>
              ) : (
                <Caption>{t('venue.closed')}</Caption>
              )}
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}

/** A tick per amenity on the list (#667), in the list's order. */
function AmenityFields({ ticked }: { ticked: readonly string[] }) {
  const t = useTranslations('admin.photos.info');
  const tAmenity = useTranslations('amenities');
  const ids = useId();

  return (
    <fieldset className="grid gap-1" data-info-amenities>
      <legend className="text-content-default text-sm font-medium">{t('venue.amenities')}</legend>
      <Caption>{t('venue.amenitiesHint')}</Caption>
      <div className="grid gap-x-4 sm:grid-cols-2">
        {VENUE_AMENITIES.map((a) => (
          <div key={a} className="flex min-h-11 items-center gap-2">
            <Checkbox
              id={`${ids}-${a}`}
              name="amenity"
              value={a}
              defaultChecked={ticked.includes(a)}
            />
            <Label htmlFor={`${ids}-${a}`} className="cursor-pointer">
              {tAmenity(a)}
            </Label>
          </div>
        ))}
      </div>
    </fieldset>
  );
}
