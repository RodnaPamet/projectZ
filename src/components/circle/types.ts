/** `GET /api/v1/me/circle` (P96). */
export interface MyCircleDto {
  members: Array<{ userId: string; name: string | null; avatarUrl: string | null; since: string }>;
  incoming: CircleRequestDto[];
  outgoing: CircleRequestDto[];
}

export interface CircleRequestDto {
  requestId: string;
  userId: string;
  name: string | null;
  avatarUrl: string | null;
  createdAt: string;
}

/** Where the caller stands with one player (`PlayerCard.circle`, the answer to a request). */
export type CircleStateDto =
  { state: 'NONE' | 'MEMBER' } | { state: 'REQUESTED' | 'INCOMING'; requestId: string };
