'use client';

import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';

import type { MeDto } from '@/app/api/v1/_lib/dto';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { InitialsAvatar } from '@/components/ui/initials-avatar';
import { InlineNotice } from '@/components/ui/inline-notice';
import { Modal } from '@/components/ui/modal';
import { isApiClientError } from '@/lib/data/errors';
import { KEYS, V1 } from '@/lib/data/keys';
import { useV1Mutation } from '@/lib/data/use-v1-mutation';
import { MAX_UPLOAD_BYTES } from '@/lib/media/limits';

import { PROFILE_ROW } from './ProfileSection';
import { useAccount } from './use-account';

/**
 * The types the file input offers. HEIC is left out on purpose: iOS converts
 * a picked photo to JPEG when the input does not list it, and the server's
 * image library cannot decode most HEIC files (src/lib/media/image.ts).
 */
const ACCEPT = 'image/jpeg,image/png,image/webp';
const TYPES = new Set(ACCEPT.split(','));

export type PictureErrorKey =
  | 'EMPTY'
  | 'TOO_LARGE'
  | 'UNSUPPORTED_TYPE'
  | 'TOO_MANY_PIXELS'
  | 'UNREADABLE'
  | 'MEDIA_NOT_CONFIGURED'
  | 'RATE_LIMITED'
  | 'FAILED';

const REASONS = new Set([
  'EMPTY',
  'TOO_LARGE',
  'UNSUPPORTED_TYPE',
  'TOO_MANY_PIXELS',
  'UNREADABLE',
]);

/** The server's refusal as a catalogue key; anything unknown is FAILED. */
export function pictureErrorKey(e: unknown): PictureErrorKey {
  if (!isApiClientError(e)) return 'FAILED';
  if (e.code === 'PICTURE_REFUSED') {
    const reason = (e.details as { reason?: unknown } | undefined)?.reason;
    return typeof reason === 'string' && REASONS.has(reason)
      ? (reason as PictureErrorKey)
      : 'UNREADABLE';
  }
  if (e.code === 'MEDIA_NOT_CONFIGURED' || e.code === 'RATE_LIMITED') return e.code;
  return 'FAILED';
}

/** The file as a `data:` URL, for the preview: the page's CSP shows `data:` images, not `blob:`. */
function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('unreadable'));
    reader.readAsDataURL(file);
  });
}

/**
 * «Снимка» on /me/profile (#668): the player's own picture, uploaded, changed
 * or removed here, as the phone does it through the same API.
 *
 * A picked file is shown first, in a dialog, the way it will be cropped (a
 * circle from the centre), and is sent only on «Запази»
 * (`PUT /api/v1/me/avatar`). The account read the header shows is changed at
 * once to the preview and re-read when the server answers, so what stays is
 * the server's square copy; a refusal puts the old picture back and says why.
 * «Премахни» asks first: the initials show until a new picture is uploaded,
 * and no sign-in brings the Google or Facebook picture back.
 *
 * The obvious refusals (a type the server would not take, a file over 8 MB)
 * are caught before anything is sent; the server checks again, and decides
 * by the file's content, not its name.
 */
export function ProfilePictureRow({ seed, name }: { seed: MeDto; name: string }) {
  const t = useTranslations('profile.picture');
  const { account } = useAccount(seed);
  const inputRef = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<{ file: File; preview: string } | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [error, setError] = useState<PictureErrorKey | null>(null);

  const key = KEYS.account();
  const upload = useV1Mutation<{ file: File; preview: string }, unknown, MeDto>({
    url: () => V1.myAvatar(),
    method: 'PUT',
    body: ({ file }) => {
      const form = new FormData();
      form.set('file', file);
      return form;
    },
    target: { key },
    update: (visible, { preview }) => ({ ...visible, avatarUrl: preview }),
    fallback: seed,
  });
  const remove = useV1Mutation<void, unknown, MeDto>({
    url: () => V1.myAvatar(),
    method: 'DELETE',
    target: { key },
    update: (visible) => ({ ...visible, avatarUrl: null }),
    fallback: seed,
  });
  const busy = upload.isMutating || remove.isMutating;

  async function pick(file: File | undefined) {
    // The same file twice in a row must fire `change` again.
    if (inputRef.current) inputRef.current.value = '';
    if (!file) return;
    setError(null);
    // Some Android pickers and file managers give a real JPEG no type at all:
    // that goes to the server, which decides by the file's first bytes. Only
    // a type that is set and is not one we take is refused here.
    if (file.type !== '' && !TYPES.has(file.type)) return setError('UNSUPPORTED_TYPE');
    if (file.size === 0) return setError('EMPTY');
    if (file.size > MAX_UPLOAD_BYTES) return setError('TOO_LARGE');
    try {
      setPicked({ file, preview: await readAsDataUrl(file) });
      setPreviewOpen(true);
    } catch {
      setError('UNREADABLE');
    }
  }

  async function save() {
    if (!picked) return;
    setPreviewOpen(false);
    setError(null);
    try {
      await upload.trigger(picked);
      setPicked(null);
    } catch (e) {
      setError(pictureErrorKey(e));
    }
  }

  async function clear() {
    setRemoveOpen(false);
    setError(null);
    try {
      await remove.trigger();
    } catch (e) {
      setError(pictureErrorKey(e));
    }
  }

  return (
    <>
      <div className={PROFILE_ROW} data-testid="profile-picture">
        <div className="flex min-w-0 items-center gap-3">
          <InitialsAvatar value={name} size="md" imageUrl={account.avatarUrl} />
          <div className="min-w-0">
            <p className="text-content-default text-sm">{t('label')}</p>
            <p className="text-content-muted text-xs">{t('hint')}</p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-1">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            data-testid="profile-picture-upload"
          >
            {account.avatarUrl ? t('change') : t('upload')}
          </Button>
          {account.avatarUrl ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => setRemoveOpen(true)}
              data-testid="profile-picture-remove"
            >
              {t('remove')}
            </Button>
          ) : null}
        </div>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-label={t('label')}
          onChange={(e) => void pick(e.target.files?.[0])}
          data-testid="profile-picture-input"
        />
      </div>
      {error ? (
        <InlineNotice variant="error" className="mx-4 mb-2" data-testid="profile-picture-error">
          {t(`error.${error}`, { max: Math.round(MAX_UPLOAD_BYTES / (1024 * 1024)) })}
        </InlineNotice>
      ) : null}

      <Modal
        showModal={previewOpen}
        setShowModal={setPreviewOpen}
        size="sm"
        title={t('previewTitle')}
      >
        <Modal.Header title={t('previewTitle')} description={t('previewDescription')} />
        <Modal.Body className="flex justify-center py-4">
          {picked ? (
            <InitialsAvatar
              value={name}
              size="lg"
              imageUrl={picked.preview}
              className="h-40 w-40"
            />
          ) : null}
        </Modal.Body>
        <Modal.Actions>
          <Button type="button" variant="secondary" onClick={() => setPreviewOpen(false)}>
            {t('cancel')}
          </Button>
          <Button type="button" onClick={() => void save()} data-testid="profile-picture-save">
            {t('save')}
          </Button>
        </Modal.Actions>
      </Modal>

      <ConfirmDialog
        showModal={removeOpen}
        setShowModal={setRemoveOpen}
        tone="danger"
        title={t('removeConfirm.title')}
        description={t('removeConfirm.description')}
        confirmLabel={t('removeConfirm.yes')}
        cancelLabel={t('removeConfirm.no')}
        onConfirm={() => void clear()}
      />
    </>
  );
}
