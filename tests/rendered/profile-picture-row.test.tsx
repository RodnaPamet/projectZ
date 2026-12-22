import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SWRConfig } from 'swr';

import type { MeDto } from '@/app/api/v1/_lib/dto';
import { pictureErrorKey, ProfilePictureRow } from '@/components/profile/ProfilePictureRow';
import { TooltipProvider } from '@/components/ui/tooltip';
import { __resetSessionExpiryForTests } from '@/lib/auth/session-expiry';
import { ApiClientError } from '@/lib/data/errors';
import { DataProvider, ViewerScope } from '@/lib/data/provider';
import { __resetViewerForTests } from '@/lib/data/viewer';

import { messages, withIntl } from '../helpers/intl';
import { fail, installFakeFetch, ok, tick, type FakeAnswer } from '../unit/data/fake-v1';

/**
 * «Снимка» on /me/profile (#668), against the REAL Bulgarian catalogue and a
 * fake v1: upload with a preview first, change, remove after asking, and the
 * refusals said in words, the obvious ones before anything is sent.
 */

const p = messages.profile.picture;
const SERVER_URL =
  'https://media.playerz.test/avatars/usr_player/upload-' + 'a'.repeat(32) + '.webp';

const me = (over: Partial<MeDto> = {}): MeDto => ({
  id: 'usr_player',
  name: 'Ана Петрова',
  email: 'ana@playerz.test',
  avatarUrl: null,
  locale: 'bg',
  sports: [],
  searchable: true,
  ratingPublic: true,
  phone: { required: false, verified: false, number: null },
  accountKind: 'PLAYER',
  landing: { reason: 'player', club: null },
  ...over,
});

function mount(seed: MeDto) {
  return render(
    withIntl(
      <DataProvider>
        <SWRConfig value={{ provider: () => new Map() }}>
          <TooltipProvider>
            <ViewerScope viewerId="usr_player">
              <ProfilePictureRow seed={seed} name="Ана Петрова" />
            </ViewerScope>
          </TooltipProvider>
        </SWRConfig>
      </DataProvider>,
    ),
  );
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

/** A tiny PNG: the row reads it as a `data:` URL for the preview. */
const png = (name = 'me.png', type = 'image/png') =>
  new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])], name, {
    type,
  });

const shown = () =>
  within(screen.getByTestId('profile-picture'))
    .queryByTestId('initials-avatar-image')
    ?.getAttribute('src') ?? null;

async function pick(file: File) {
  await act(async () => {
    fireEvent.change(screen.getByTestId('profile-picture-input'), { target: { files: [file] } });
    await tick();
  });
}

beforeEach(() => {
  __resetSessionExpiryForTests();
  __resetViewerForTests();
});

describe('«Снимка» (#668)', () => {
  it('no picture: initials, «Качи», nothing to remove; the input asks for JPEG, PNG or WebP', () => {
    installFakeFetch(() => ok(me()));
    mount(me());
    expect(shown()).toBeNull();
    expect(screen.getByTestId('profile-picture-upload')).toHaveTextContent(p.upload);
    expect(screen.queryByTestId('profile-picture-remove')).not.toBeInTheDocument();
    expect(screen.getByTestId('profile-picture-input')).toHaveAttribute(
      'accept',
      'image/jpeg,image/png,image/webp',
    );
  });

  it('upload: a preview first, then PUT /me/avatar, shown at once and then as the server keeps it', async () => {
    const held = deferred<FakeAnswer>();
    let stored = me();
    const calls = installFakeFetch((c) => {
      if (c.method === 'PUT') return held.promise;
      return ok(stored);
    });
    mount(me());

    await pick(png());
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getAllByText(p.previewTitle).length).toBeGreaterThan(0);
    const preview = within(dialog).getByTestId('initials-avatar-image');
    expect(preview.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
    // Nothing is sent until «Запази».
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);

    fireEvent.click(within(dialog).getByTestId('profile-picture-save'));
    await waitFor(() => expect(shown()).toMatch(/^data:image\/png;base64,/));
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put.url).toBe('/api/v1/me/avatar');
    expect((put.form!.get('file') as File).name).toBe('me.png');
    expect(put.headers['x-playerz-viewer']).toBe('usr_player');

    stored = me({ avatarUrl: SERVER_URL });
    await act(async () => {
      held.resolve(ok({ avatarUrl: SERVER_URL }));
      await tick();
    });
    await waitFor(() => expect(shown()).toBe(SERVER_URL));
    expect(screen.getByTestId('profile-picture-upload')).toHaveTextContent(p.change);
    expect(screen.queryByTestId('profile-picture-error')).not.toBeInTheDocument();
  });

  it('a type it does not take, or a file over 8 MB, is caught before anything is sent', async () => {
    const calls = installFakeFetch(() => ok(me()));
    mount(me());

    await pick(png('me.gif', 'image/gif'));
    expect(screen.getByTestId('profile-picture-error')).toHaveTextContent(p.error.UNSUPPORTED_TYPE);

    const big = png();
    Object.defineProperty(big, 'size', { value: 9 * 1024 * 1024 });
    await pick(big);
    expect(screen.getByTestId('profile-picture-error')).toHaveTextContent(
      p.error.TOO_LARGE.replace('{max}', '8'),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('a file with no type at all (some Android pickers) goes on to the server, which decides by its bytes', async () => {
    const calls = installFakeFetch((c) =>
      c.method === 'PUT' ? ok({ avatarUrl: SERVER_URL }) : ok(me()),
    );
    mount(me());

    await pick(png('IMG_0001.jpg', ''));
    expect(screen.queryByTestId('profile-picture-error')).not.toBeInTheDocument();
    fireEvent.click(within(await screen.findByRole('dialog')).getByTestId('profile-picture-save'));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
  });

  it('too many uploads: the server’s 429 is said in words', async () => {
    installFakeFetch((c) =>
      c.method === 'PUT' ? fail(429, 'RATE_LIMITED') : ok(me({ avatarUrl: SERVER_URL })),
    );
    mount(me({ avatarUrl: SERVER_URL }));

    await pick(png());
    fireEvent.click(within(await screen.findByRole('dialog')).getByTestId('profile-picture-save'));
    expect(await screen.findByTestId('profile-picture-error')).toHaveTextContent(
      p.error.RATE_LIMITED,
    );
    await waitFor(() => expect(shown()).toBe(SERVER_URL));
  });

  it('a picture the server refuses: the old one comes back, and the row says why', async () => {
    installFakeFetch((c) =>
      c.method === 'PUT'
        ? {
            status: 400,
            body: {
              error: { code: 'PICTURE_REFUSED', message: 'x', details: { reason: 'UNREADABLE' } },
            },
          }
        : ok(me({ avatarUrl: SERVER_URL })),
    );
    mount(me({ avatarUrl: SERVER_URL }));

    await pick(png());
    fireEvent.click(within(await screen.findByRole('dialog')).getByTestId('profile-picture-save'));
    expect(await screen.findByTestId('profile-picture-error')).toHaveTextContent(
      p.error.UNREADABLE,
    );
    await waitFor(() => expect(shown()).toBe(SERVER_URL));
  });

  it('remove asks first, then DELETE /me/avatar, and the initials show', async () => {
    let stored = me({ avatarUrl: SERVER_URL });
    const calls = installFakeFetch((c) => {
      if (c.method === 'DELETE') {
        stored = me();
        return ok({ avatarUrl: null });
      }
      return ok(stored);
    });
    mount(me({ avatarUrl: SERVER_URL }));
    expect(shown()).toBe(SERVER_URL);

    fireEvent.click(screen.getByTestId('profile-picture-remove'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getAllByText(p.removeConfirm.description).length).toBeGreaterThan(0);
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);

    fireEvent.click(within(dialog).getByRole('button', { name: p.removeConfirm.yes }));
    await waitFor(() => expect(shown()).toBeNull());
    expect(calls.find((c) => c.method === 'DELETE')!.url).toBe('/api/v1/me/avatar');
    expect(screen.getByTestId('profile-picture-upload')).toHaveTextContent(p.upload);
  });

  it('a removal that fails puts the picture back and says so', async () => {
    installFakeFetch((c) =>
      c.method === 'DELETE' ? fail(500, 'INTERNAL') : ok(me({ avatarUrl: SERVER_URL })),
    );
    mount(me({ avatarUrl: SERVER_URL }));
    fireEvent.click(screen.getByTestId('profile-picture-remove'));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: p.removeConfirm.yes }),
    );
    expect(await screen.findByTestId('profile-picture-error')).toHaveTextContent(p.error.FAILED);
    await waitFor(() => expect(shown()).toBe(SERVER_URL));
  });
});

describe('pictureErrorKey', () => {
  const err = (code: string, details?: unknown) =>
    new ApiClientError({ status: 400, code, message: code, details });

  it('maps every refusal the API gives to words, and anything else to FAILED', () => {
    expect(pictureErrorKey(err('PICTURE_REFUSED', { reason: 'TOO_MANY_PIXELS' }))).toBe(
      'TOO_MANY_PIXELS',
    );
    expect(pictureErrorKey(err('PICTURE_REFUSED', { reason: 'SOMETHING_NEW' }))).toBe('UNREADABLE');
    expect(pictureErrorKey(err('MEDIA_NOT_CONFIGURED'))).toBe('MEDIA_NOT_CONFIGURED');
    expect(pictureErrorKey(err('RATE_LIMITED'))).toBe('RATE_LIMITED');
    expect(pictureErrorKey(err('INTERNAL'))).toBe('FAILED');
    expect(pictureErrorKey(new Error('boom'))).toBe('FAILED');
  });

  it('has words for every key in both languages', () => {
    for (const key of Object.keys(p.error)) {
      expect(messages.profile.picture.error[key as keyof typeof p.error]).toBeTruthy();
    }
  });
});
