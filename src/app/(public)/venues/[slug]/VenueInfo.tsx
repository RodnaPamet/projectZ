import { formatInTimeZone } from 'date-fns-tz';
import { getTranslations } from 'next-intl/server';

import { Heading } from '@/components/ui/typography';
import { cn } from '@/lib/cn';
import { WEEK_MONDAY_FIRST, type OpeningDay, type VenueAmenity } from '@/lib/venues/facilities';

/**
 * «Работно време» and «Удобства» on a venue page (#667): what the club gave in
 * «Информация». The week Monday first, each day its hours or «Затворено», and
 * today's day marked in the venue's own time; then what the venue has besides
 * its courts.
 *
 * Each half is left out when the club has not filled it in, and the section
 * with them: a venue that gave nothing does not grow an empty heading, and an
 * empty week is "not given", never "closed every day".
 *
 * Display only, as the hours are everywhere: the slots above follow each
 * court's own hours.
 *
 * The section has no name of its own: each half has its h2, and its list is
 * labelled by it. Naming the section after one half misnamed the other.
 *
 * A Server Component with no script: the same for everybody.
 */
export async function VenueInfo({
  hours,
  amenities,
  timezone,
  now = new Date(),
}: {
  hours: OpeningDay[];
  amenities: VenueAmenity[];
  timezone: string;
  now?: Date;
}) {
  if (hours.length === 0 && amenities.length === 0) return null;
  const [t, tDay, tAmenity] = await Promise.all([
    getTranslations('venue.info'),
    getTranslations('common.calendar.weekday'),
    getTranslations('amenities'),
  ]);
  // ISO day of the week at the venue (1 = Monday … 7 = Sunday), as `getDay()`.
  const today = Number(formatInTimeZone(now, timezone, 'i')) % 7;

  return (
    <section
      className="in-shell:px-0 grid gap-6 px-6 sm:grid-cols-2 md:px-0"
      data-testid="venue-info"
    >
      {hours.length > 0 && (
        <div className="flex flex-col gap-3">
          <Heading level={2} id="venue-hours" className="text-lg">
            {t('hours')}
          </Heading>
          <dl aria-labelledby="venue-hours" className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            {WEEK_MONDAY_FIRST.map((d) => {
              const day = hours.find((h) => h.dayOfWeek === d);
              const isToday = d === today;
              return (
                <div
                  key={d}
                  className={cn(
                    'col-span-2 grid grid-cols-subgrid text-sm',
                    isToday ? 'text-content-emphasis font-medium' : 'text-content-default',
                  )}
                  data-day={d}
                  aria-current={isToday ? 'date' : undefined}
                >
                  <dt>
                    {tDay(String(d) as never)}
                    {isToday && (
                      <span className="text-content-muted font-normal"> · {t('today')}</span>
                    )}
                  </dt>
                  <dd className={cn(!day && 'text-content-muted')}>
                    {day ? t('range', { open: day.open, close: day.close }) : t('closed')}
                  </dd>
                </div>
              );
            })}
          </dl>
        </div>
      )}
      {amenities.length > 0 && (
        <div className="flex flex-col gap-3">
          <Heading level={2} id="venue-amenities" className="text-lg">
            {t('amenities')}
          </Heading>
          <ul aria-labelledby="venue-amenities" className="text-content-default grid gap-1 text-sm">
            {amenities.map((a) => (
              <li key={a}>{tAmenity(a)}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
