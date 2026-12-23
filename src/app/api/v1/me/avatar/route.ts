import { type NextRequest } from 'next/server';

import { pictureRefused, removeMyAvatar, uploadMyAvatar } from '@/app-layer/usecases/my-avatar';
import { fileFromMultipart, readCappedBody } from '@/app/api/v1/_lib/capped-body';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { ok } from '@/app/api/v1/_lib/envelope';
import { UnauthorizedError } from '@/lib/errors/types';
import { MAX_UPLOAD_BYTES } from '@/lib/media/limits';
import { getRequestId } from '@/lib/observability/context';
import { MEDIA_UPLOAD_LIMIT } from '@/lib/security/rate-limit';

/**
 * PUT    /api/v1/me/avatar   upload my own profile picture
 * DELETE /api/v1/me/avatar   remove it
 *
 * The player's own picture (#668, owner 2026-12-22), on the phone and on the
 * web, shown at once. `multipart/form-data` with the file under `file`: a
 * JPEG, PNG or WebP picture, 8 MB at most, accepted by what its first bytes
 * say it is, never by its name or the type the client claimed. The server
 * keeps one square WebP of it, at most 256 px a side, with nothing of the
 * original's metadata (`uploadMyAvatar`). Anything else is 400
 * `PICTURE_REFUSED` with `details.reason` (`EMPTY`, `TOO_LARGE`,
 * `UNSUPPORTED_TYPE`, `TOO_MANY_PIXELS`, `UNREADABLE`); 503
 * `MEDIA_NOT_CONFIGURED` where uploads are off.
 *
 * Both answer `{ avatarUrl }`: the picture as `GET /me` now shows it, or null
 * for the initials. After either, no sign-in copies the Google or Facebook
 * picture again.
 *
 * The body is read through a cap, so an oversized upload is refused without
 * being buffered. The upload has the media budget per client address, and its
 * own per account (10 an hour).
 */

/** The file plus the multipart framing around it. */
const MAX_BODY_BYTES = MAX_UPLOAD_BYTES + 64 * 1024;

async function putHandler(req: NextRequest) {
  // 401 before the body is read.
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  const userId = ctx.userId;

  const body = await readCappedBody(req, MAX_BODY_BYTES, () => pictureRefused('TOO_LARGE'));
  const file = await fileFromMultipart(body, req.headers.get('content-type') ?? '');
  if (!file) throw pictureRefused('UNSUPPORTED_TYPE');

  return ok(await uploadMyAvatar(userId, file.bytes));
}

async function deleteHandler(req: NextRequest) {
  const ctx = await contextFromRequest(req, { slug: null, requestId: getRequestId() });
  if (!ctx.userId) throw new UnauthorizedError('Authentication required');
  return ok(await removeMyAvatar(ctx.userId));
}

export const PUT = defineV1Route(putHandler, {
  rateLimit: { config: MEDIA_UPLOAD_LIMIT, scope: 'avatar-upload' },
});
export const DELETE = defineV1Route(deleteHandler);
