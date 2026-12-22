import { reportReason, viewPlayerCard, type ReportInput } from '@/app-layer/usecases/messaging';
import { fileChatReport } from '@/app-layer/usecases/messaging-directory';
import { runAsUserOnly } from '@/lib/db/rls-middleware';
import { AppError, RateLimitedError, UnauthorizedError } from '@/lib/errors/types';
import { deleteAvatarObjectsQuietly } from '@/lib/media/avatar-objects';
import {
  avatarKeyOfUrl,
  avatarOwnerOf,
  avatarUrlOf,
  isAvatarKey,
  ownAvatar,
} from '@/lib/media/avatar-url';
import { MAX_UPLOAD_BYTES } from '@/lib/media/limits';
import { getMediaStorage } from '@/lib/media/storage';
import { checkRateLimit, type RateLimitConfig } from '@/lib/security/rate-limit';
import { isRateLimitBypassed } from '@/lib/security/rate-limit-middleware';

/**
 * A PROFILE PICTURE THE PLAYER CHOOSES THEMSELVES (#668, owner 2026-12-22).
 *
 * Until now `User.avatarUrl` came only from the sign-in: a copy of the Google
 * or Facebook picture (#458). Now a player uploads their own, on the phone and
 * on the web, and it shows at once; or removes it, and the initials show.
 *
 * ═══ THE SAME PIPELINE AS A PROVIDER'S PICTURE ═══
 *
 *   check     the body is capped at `MAX_UPLOAD_BYTES` before it is read
 *             (the route); the format is decided by the file's first bytes,
 *             JPEG, PNG or WebP (HEIC is sniffed, and refused UNREADABLE when
 *             this build of sharp cannot decode it, as a venue photo's is)
 *   process   `processAvatar`: one square WebP of `AVATAR_SIZE` px at most,
 *             re-encoded from pixels, so no EXIF, GPS or polyglot survives
 *   store     `avatars/{userId}/upload-{hash}.webp`, create-only, immutable
 *   save      `User.avatarUrl` = that key, `providerPictureOffAt` = now
 *   clean     the picture it replaced is deleted after the save; a delete
 *             that fails is left to the daily sweep (`sweepOrphanAvatars`)
 *
 * Objects first, then the row: a failure can only leave an object no row
 * names, which the sweep deletes, never a row naming nothing.
 *
 * ═══ A REMOVED PICTURE STAYS REMOVED ═══
 *
 * Removing clears the key and sets `providerPictureOffAt`, and from then on
 * no sign-in copies the provider's picture again (`syncAvatarAtSignIn`). An
 * upload sets it too, so a Facebook sign-in never puts its picture over the
 * person's own. Nothing turns it back off: a person who wants the provider's
 * picture uploads it.
 *
 * ═══ OTHER PLAYERS REPORT IT ═══
 *
 * Through the existing reports (#375): a reason, and their own words if they
 * want (`ReportDialog`). The report is a `PROFILE` case in the platform's
 * moderation queue whose subject is the PICTURE, its key
 * (`avatars/{userId}/…`): one case per picture however many report it, and a
 * new picture is a new subject, with its own reports and its own case. A
 * moderator can remove that picture (`resolveChatCase`), and only while it is
 * still the one the player shows. Only somebody shown the player's card may
 * report its picture (`viewPlayerCard`'s rule), never their own, and the
 * player is not told who.
 *
 * ═══ BINDING ═══
 *
 * `app_user` has no row security (global by design): the WHERE on the
 * session's user id is what keeps a write to the caller's own row, and that id
 * comes from the verified session, never from the request.
 */

/** Uploads of one's own picture: a person trying a few is plenty, a loop is not. */
export const AVATAR_UPLOAD_LIMIT: RateLimitConfig = {
  maxAttempts: 10,
  windowMs: 60 * 60 * 1000,
};

/** Reports of pictures one account may file: a handful a day, as for game notes. */
export const AVATAR_REPORT_LIMIT: RateLimitConfig = {
  maxAttempts: 10,
  windowMs: 24 * 3_600_000,
};

/** Why an uploaded file was refused: `details.reason` on `PICTURE_REFUSED`. */
export type PictureRefusal =
  'EMPTY' | 'TOO_LARGE' | 'UNSUPPORTED_TYPE' | 'TOO_MANY_PIXELS' | 'UNREADABLE';

/** A refusal with a stable code a client can switch on. */
export class ProfilePictureError extends AppError {
  constructor(code: string, status: number, message: string, details?: Record<string, unknown>) {
    super(message, code, status, true, details);
    this.name = 'ProfilePictureError';
  }
}

/** The file is not a picture we take: 400 `PICTURE_REFUSED`, `details.reason` says why. */
export const pictureRefused = (reason: PictureRefusal) =>
  new ProfilePictureError(
    'PICTURE_REFUSED',
    400,
    'Upload a JPEG, PNG or WebP picture of 8 MB at most.',
    { reason },
  );

const mediaNotConfigured = () =>
  new ProfilePictureError('MEDIA_NOT_CONFIGURED', 503, 'Picture uploads are not set up.');

async function enforceRate(key: string, config: RateLimitConfig, message: string): Promise<void> {
  if (isRateLimitBypassed()) return;
  const r = await checkRateLimit(key, config);
  if (!r.allowed) throw new RateLimitedError(message);
}

/** What the person's picture is now: our media URL, or null for the initials. */
export interface MyAvatar {
  avatarUrl: string | null;
}

/**
 * Save `key` as the person's picture, or clear it with null, and say which
 * picture it replaced. Null when the account is gone or deleted.
 */
async function savePicture(
  userId: string,
  key: string | null,
): Promise<{ previous: string | null } | null> {
  return runAsUserOnly(userId, async (db) => {
    const before = await db.user.findUnique({
      where: { id: userId },
      select: { avatarUrl: true, deletedAt: true },
    });
    if (!before || before.deletedAt) return null;
    const saved = await db.user.updateMany({
      where: { id: userId, deletedAt: null },
      data: { avatarUrl: ownAvatar(key), providerPictureOffAt: new Date() },
    });
    return saved.count === 1 ? { previous: before.avatarUrl } : null;
  });
}

/**
 * The person uploads their own picture: `PUT /api/v1/me/avatar`. `bytes` is
 * the file, already read through the route's cap. Answers the picture's URL.
 */
export async function uploadMyAvatar(userId: string, bytes: Buffer): Promise<MyAvatar> {
  const storage = getMediaStorage();
  if (!storage) throw mediaNotConfigured();
  if (bytes.length === 0) throw pictureRefused('EMPTY');
  if (bytes.length > MAX_UPLOAD_BYTES) throw pictureRefused('TOO_LARGE');
  await enforceRate(
    `avatar-upload:u:${userId}`,
    AVATAR_UPLOAD_LIMIT,
    'Too many pictures. Try again later.',
  );

  // Loaded here: sharp (a native module) only when somebody uploads, never
  // for the reads that show a picture.
  const [{ storeUploadedAvatar }, { ImageRejectedError }] = await Promise.all([
    import('@/lib/media/avatars'),
    import('@/lib/media/image'),
  ]);
  let key: string;
  try {
    key = await storeUploadedAvatar(storage, userId, bytes);
  } catch (e) {
    if (e instanceof ImageRejectedError) {
      // A picture is shown at 256 px at most, so "too small" is no refusal
      // here: `processAvatar` has no minimum, and the reasons are the rest.
      throw pictureRefused(e.reason === 'TOO_SMALL' ? 'UNREADABLE' : e.reason);
    }
    throw e;
  }

  const saved = await savePicture(userId, key);
  if (!saved) {
    // The account went while the picture was processed: nothing names it.
    await deleteAvatarObjectsQuietly(storage, [key]);
    throw new UnauthorizedError('Authentication required');
  }
  // The same bytes again are the same name: then nothing was replaced.
  if (isAvatarKey(saved.previous) && saved.previous !== key) {
    await deleteAvatarObjectsQuietly(storage, [saved.previous]);
  }
  return { avatarUrl: avatarUrlOf(key) };
}

/**
 * The person removes their picture: `DELETE /api/v1/me/avatar`. The initials
 * show, and no sign-in brings the provider's picture back. Idempotent.
 */
export async function removeMyAvatar(userId: string): Promise<MyAvatar> {
  const saved = await savePicture(userId, null);
  if (!saved) throw new UnauthorizedError('Authentication required');
  const storage = getMediaStorage();
  if (storage && isAvatarKey(saved.previous)) {
    await deleteAvatarObjectsQuietly(storage, [saved.previous]);
  }
  return { avatarUrl: null };
}

/**
 * Report another player's picture to the platform's moderators (#668):
 * `POST /api/v1/players/{id}/avatar/report`. The report names the picture
 * the card shows now, by its key: one open case per picture however many
 * report it (`reportContent`), and reporting the same picture twice is one
 * report. A new picture is a new subject, so an earlier report of an older
 * one neither swallows this one nor reaches its case.
 *
 *   PLAYER_ACCOUNT_REQUIRED  the caller is not a player (a club, undecided)
 *   PLAYER_NOT_FOUND         nobody the caller is shown the card of
 *   REPORT_OWN_PICTURE       the caller's own
 *   PICTURE_NOT_FOUND        the player shows no picture
 */
export async function reportPlayerAvatar(input: {
  userId: string;
  playerId: string;
  report: ReportInput;
}): Promise<{ reported: true }> {
  if (input.playerId === input.userId) {
    throw new ProfilePictureError('REPORT_OWN_PICTURE', 400, 'You cannot report your own picture.');
  }
  // The card's own rule: whoever could write to them. It also refuses a
  // caller who is not a live player, and anybody in a block with them.
  const card = await viewPlayerCard({ kind: 'player', userId: input.userId }, input.playerId);
  // The card shows our copy's URL; the key behind it is what the case is about.
  const key = avatarKeyOfUrl(card.avatarUrl);
  if (!key || avatarOwnerOf(key) !== input.playerId) {
    throw new ProfilePictureError('PICTURE_NOT_FOUND', 404, 'This player has no picture.');
  }
  await enforceRate(
    `avatar-report:u:${input.userId}`,
    AVATAR_REPORT_LIMIT,
    'Too many reports. Try again tomorrow.',
  );
  await fileChatReport({
    subjectType: 'PROFILE',
    subjectId: key,
    reporterUserId: input.userId,
    reason: reportReason(input.report),
  });
  return { reported: true };
}
