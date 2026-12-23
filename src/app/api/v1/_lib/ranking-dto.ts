import type { NationalRankingPage } from '@/app-layer/usecases/national-ranking';

/**
 * `GET /rankings/{sport}` (#795), for `viewerId`: the page with the caller's
 * own row marked. One mapper for the route and the web's /rankings/{sport},
 * which seeds its first page with it, so the first revalidation cannot swap
 * one shape for another.
 */
export function toNationalRankingDto(page: NationalRankingPage, viewerId: string) {
  return {
    sport: page.sport,
    total: page.total,
    items: page.items.map((r) => ({ ...r, isYou: r.userId === viewerId })),
    nextCursor: page.nextCursor,
  };
}

export type NationalRankingDto = ReturnType<typeof toNationalRankingDto>;
export type NationalRankingRowDto = NationalRankingDto['items'][number];
