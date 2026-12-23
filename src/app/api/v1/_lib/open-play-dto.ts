import type { OpenGameRequestStatus, SportType } from '@prisma/client';

import type {
  BookingGameView,
  MyGameRequest,
  OpenGameHalf,
  OpenGamePlayer,
  OpenGameSummary,
  RequestCard,
} from '@/app-layer/usecases/open-play';
import type { CityKey } from '@/lib/geo/cities';

import { cityNames, type CityNames } from './city-names';

/**
 * Wire shapes for open play (#376). Dates are ISO strings. What anyone sees
 * of a game (`OpenGameDto`) never carries a user id, a booking id, an email or
 * a phone; the booker's own view of their requests carries the askers' user
 * ids, which is what opening a conversation with one of them takes.
 */

export type OpenGameRequestStatusDto = OpenGameRequestStatus;

export interface OpenGameDto {
  id: string;
  sport: SportType;
  resourceType: string;
  courtName: string;
  isIndoor: boolean;
  venue: {
    id: string;
    slug: string;
    name: string;
    city: string;
    /** The canonical city and its names (#667), as on a venue card. */
    cityKey: string | null;
    cityNames: CityNames;
    logoUrl: string | null;
  };
  courtPrice: { totalCents: number; currency: string };
  /** Booker first; null unless the viewer books, plays or has asked (#668). */
  players: OpenGamePlayer[] | null;
  /** The two halves' counts (#796); null for a game with no sides. */
  sides: { A: OpenGameHalf; B: OpenGameHalf } | null;
  startTs: string;
  endTs: string;
  timezone: string;
  /** The club's cancellation cutoff: a player who joins after it cannot leave. */
  cutoffAt: string;
  /** Asking to join closes then: an hour before the start (owner 2026-12-09). */
  playersUntil: string;
  capacity: number;
  playersCount: number;
  spotsLeft: number;
  open: boolean;
  levelMin: number | null;
  levelMax: number | null;
  note: string | null;
  booker: { firstName: string | null; avatarUrl: string | null };
  viewer: {
    isBooker: boolean;
    isPlaying: boolean;
    bookingId: string | null;
    request: { id: string; status: OpenGameRequestStatusDto } | null;
    /** The game's level wish fits the viewer (#576); null when there is nothing to say. */
    levelFits: boolean | null;
  } | null;
}

export function toOpenGameDto(g: OpenGameSummary): OpenGameDto {
  return {
    id: g.id,
    sport: g.sport,
    resourceType: g.resourceType,
    courtName: g.courtName,
    isIndoor: g.isIndoor,
    venue: { ...g.venue, cityNames: cityNames(g.venue.city, g.venue.cityKey as CityKey | null) },
    courtPrice: g.courtPrice,
    players: g.players,
    sides: g.sides,
    startTs: g.startTs.toISOString(),
    endTs: g.endTs.toISOString(),
    timezone: g.timezone,
    cutoffAt: g.cutoffAt.toISOString(),
    playersUntil: g.playersUntil.toISOString(),
    capacity: g.capacity,
    playersCount: g.playersCount,
    spotsLeft: g.spotsLeft,
    open: g.open,
    levelMin: g.levelMin,
    levelMax: g.levelMax,
    note: g.note,
    booker: g.booker,
    viewer: g.viewer,
  };
}

export interface OpenGameRequestDto {
  id: string;
  status: OpenGameRequestStatusDto;
  note: string | null;
  askedAt: string;
  decidedAt: string | null;
  participantId: string | null;
  player: {
    userId: string;
    name: string | null;
    avatarUrl: string | null;
    /** Declared levels, and the rating beside each while ranking is on (#576). */
    sports: Array<{
      sport: SportType;
      level: number;
      rating: { level: number; provisional: boolean } | null;
    }>;
    deleted: boolean;
  };
}

function toRequestDto(r: RequestCard): OpenGameRequestDto {
  return {
    id: r.id,
    status: r.status,
    note: r.note,
    askedAt: r.askedAt.toISOString(),
    decidedAt: r.decidedAt?.toISOString() ?? null,
    participantId: r.participantId,
    player: r.player,
  };
}

/** `GET/PUT/DELETE /me/bookings/{id}/game`, and each answer to a request. */
export interface BookingGameDto {
  viewerRole: 'BOOKER' | 'PARTICIPANT';
  bookingId: string;
  sport: SportType;
  cutoffAt: string;
  /** Looking for players closes then: an hour before the start (owner 2026-12-09). */
  playersUntil: string;
  canOpen: boolean;
  /** Why not, when `canOpen` is false. */
  closedReason: 'NOT_BOOKER' | 'LESSON' | 'NOT_CONFIRMED' | 'DEADLINE_PASSED' | 'FULL' | null;
  /** The booker may still add players they know (circle, played with): until the start. */
  canAddPlayers: boolean;
  maxSpots: number;
  game: {
    id: string;
    open: boolean;
    closedAt: string | null;
    spotsLeft: number;
    accepted: number;
    levelMin: number | null;
    levelMax: number | null;
    note: string | null;
    /** Played in two halves (#796): `GET /games/{id}` has them. */
    hasSides: boolean;
  } | null;
  requests: OpenGameRequestDto[];
  myRequest: { id: string; status: OpenGameRequestStatusDto } | null;
  /** The game chat, for the booker and an accepted player; null before one exists. */
  chatId: string | null;
}

export function toBookingGameDto(v: BookingGameView): BookingGameDto {
  return {
    viewerRole: v.viewerRole,
    bookingId: v.bookingId,
    sport: v.sport,
    cutoffAt: v.cutoffAt.toISOString(),
    playersUntil: v.playersUntil.toISOString(),
    canOpen: v.canOpen,
    closedReason: v.closedReason,
    canAddPlayers: v.canAddPlayers,
    maxSpots: v.maxSpots,
    game: v.game
      ? {
          ...v.game,
          closedAt: v.game.closedAt?.toISOString() ?? null,
        }
      : null,
    requests: v.requests.map(toRequestDto),
    myRequest: v.myRequest,
    chatId: v.chatId,
  };
}

/** `GET /me/game-requests`: «Моите заявки». */
export interface MyGameRequestDto {
  id: string;
  status: OpenGameRequestStatusDto;
  note: string | null;
  askedAt: string;
  decidedAt: string | null;
  bookingId: string | null;
  game: OpenGameDto;
}

export function toMyGameRequestDto(r: MyGameRequest): MyGameRequestDto {
  return {
    id: r.id,
    status: r.status,
    note: r.note,
    askedAt: r.askedAt.toISOString(),
    decidedAt: r.decidedAt?.toISOString() ?? null,
    bookingId: r.bookingId,
    game: toOpenGameDto(r.game),
  };
}
