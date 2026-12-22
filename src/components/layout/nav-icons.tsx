import type { ComponentType, SVGProps } from 'react';

import { BadgeCheck } from '@/components/ui/icons/glyphs/badge-check';
import { CalendarIcon } from '@/components/ui/icons/glyphs/calendar';
import { Calendar6 } from '@/components/ui/icons/glyphs/calendar6';
import { ChartLine } from '@/components/ui/icons/glyphs/chart-line';
import { CircleUser } from '@/components/ui/icons/glyphs/circle-user';
import { Crown } from '@/components/glyphs/crown';
import { Envelope } from '@/components/glyphs/envelope';
import { InvoiceDollar } from '@/components/ui/icons/glyphs/invoice-dollar';
import { LocationPin } from '@/components/glyphs/location-pin';
import { Magnifier } from '@/components/ui/icons/glyphs/magnifier';
import { MoneyBills2 } from '@/components/ui/icons/glyphs/money-bills2';
import { Msgs } from '@/components/ui/icons/glyphs/msgs';
import { OfficeBuilding } from '@/components/ui/icons/glyphs/office-building';
import { Photo } from '@/components/glyphs/photo';
import { ShieldCheck } from '@/components/ui/icons/glyphs/shield-check';
import { ShieldKeyhole } from '@/components/ui/icons/glyphs/shield-keyhole';
import { ShieldUser } from '@/components/glyphs/shield-user';
import { Trophy } from '@/components/ui/icons/glyphs/trophy';
import { UserArrowRight } from '@/components/ui/icons/glyphs/user-arrow-right';
import { UserCheck } from '@/components/glyphs/user-check';
import { Users } from '@/components/ui/icons/glyphs/users';
import { Users2 } from '@/components/ui/icons/glyphs/users2';

import type { NavIconKey } from './nav-items';

/**
 * The glyph for each nav row and tab, resolved on the CLIENT.
 *
 * The layouts are Server Components and the shells and the tab bar are client
 * ones. A component is not serialisable, so it cannot cross that boundary as a
 * prop: the server sends `iconKey` and the client looks it up here. The
 * vendored lucide glyphs, like every other icon in the vendored shell, and
 * playerz's own in `src/components/glyphs` where upstream has no glyph by
 * that name; the vendored NavItem and the tab bar render the glyph
 * `aria-hidden`, so the label stays the accessible name.
 */
export const NAV_ICONS: Record<NavIconKey, ComponentType<SVGProps<SVGSVGElement>>> = {
  calendar: CalendarIcon,
  courts: LocationPin,
  pricing: MoneyBills2,
  photos: Photo,
  players: Users,
  staff: UserCheck,
  reports: ChartLine,
  moderation: ShieldCheck,
  fees: InvoiceDollar,
  clubs: OfficeBuilding,
  usage: ChartLine,
  security: ShieldKeyhole,
  contactRequests: Envelope,
  coaches: ShieldUser,
  results: Trophy,
  tournaments: Crown,
  discover: Magnifier,
  games: Users2,
  bookings: Calendar6,
  messages: Msgs,
  profile: CircleUser,
  coachProfile: BadgeCheck,
  signIn: UserArrowRight,
};
