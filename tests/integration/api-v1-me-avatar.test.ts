import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { PlatformCapability } from '@prisma/client';
import { NextRequest } from 'next/server';
import sharp from 'sharp';

import { DELETE as removeRoute, PUT as uploadRoute } from '@/app/api/v1/me/avatar/route';
import { GET as meRoute } from '@/app/api/v1/me/route';
import { GET as queueRoute } from '@/app/api/v1/platform/moderation/cases/route';
import { POST as resolveRoute } from '@/app/api/v1/platform/moderation/message-cases/[id]/resolve/route';
import { POST as reportRoute } from '@/app/api/v1/players/[id]/avatar/report/route';
import { reportPlayerAvatar } from '@/app-layer/usecases/my-avatar';
import { resolveProviderAccount } from '@/app-layer/usecases/provider-account';
import { readPersonalData } from '@/app-layer/usecases/data-export';
import { clearAllRateLimits } from '@/lib/security/rate-limit';

import { signInAs } from '../helpers/auth';
import { prismaTestClient, seedAccount, seedTenant } from '../helpers/db';
import { enrolAndStepUp } from '../helpers/mfa';
import { asAppSuperuser, asAppUser, expectRlsIsolated } from '../helpers/rls';

/**
 * A PROFILE PICTURE THE PLAYER UPLOADS (#668), through the real routes, a real
 * database and the LOCAL storage adapter in a temporary directory.
 *
 *   upload    JPEG, PNG and WebP become one square WebP of at most 256 px,
 *             with nothing of the original's metadata; `/me` shows it at once;
 *             a new one replaces the old, whose object goes
 *   refused   by content, never by name: a GIF, a text file called .jpg, an
 *             undecodable HEIC, an empty file, a body over the cap, no
 *             multipart, no session, no media storage
 *   remove    the initials, the object gone, and no sign-in fetches the
 *             provider's picture back
 *   report    another player's picture is a PROFILE case about THAT
 *             picture (its key) in the platform queue, which app_user cannot
 *             read; a moderator's removal clears it and deletes the object; a
 *             new picture is a new case, and a picture changed before the
 *             decision is never the one removed
 *   limits    10 uploads an hour and 10 picture reports a day per account
 */

const db = prismaTestClient();
const REASON = 'picture report shift 2026-12-22';

type Json = { data?: Record<string, unknown>; error?: { code: string; details?: unknown } };

const solid = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 200, g: 40, b: 40 } } });

/** A picture other than `jpegWithGps`'s once both are cropped to the same square. */
const other = () =>
  sharp({ create: { width: 300, height: 300, channels: 3, background: { r: 30, g: 90, b: 200 } } })
    .png()
    .toBuffer();

/** A JPEG carrying an author and a GPS position in its EXIF. */
const jpegWithGps = () =>
  solid(800, 600)
    .jpeg()
    .withExif({
      IFD0: { Artist: 'Secret Photographer 668', Copyright: 'Owner 668' },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '42/1 41/1 0/1' },
    })
    .toBuffer();

describe('PUT/DELETE /api/v1/me/avatar and picture reports (#668)', () => {
  let dir: string;
  const saved = { ...process.env };

  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), '668-media-'));
  });

  beforeEach(async () => {
    await rm(dir, { recursive: true, force: true });
    process.env.MEDIA_STORAGE = 'local';
    process.env.MEDIA_LOCAL_DIR = dir;
    delete process.env.MEDIA_PUBLIC_BASE_URL;
  });

  afterAll(async () => {
    process.env = saved;
    await rm(dir, { recursive: true, force: true });
  });

  async function player(name: string) {
    const userId = await seedAccount('PLAYER', db);
    await asAppSuperuser(db, (tx) => tx.user.update({ where: { id: userId }, data: { name } }));
    return signInAs(db, { userId, memberships: [] });
  }

  function upload(
    bearer: string,
    file: Buffer | string | null,
    opts: { name?: string; type?: string } = {},
  ) {
    const form = new FormData();
    if (file !== null) {
      const body = typeof file === 'string' ? Buffer.from(file) : file;
      form.set(
        'file',
        new Blob([new Uint8Array(body)], { type: opts.type ?? 'image/jpeg' }),
        opts.name ?? 'me.jpg',
      );
    }
    return uploadRoute(
      new NextRequest('http://t/api/v1/me/avatar', {
        method: 'PUT',
        headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
        body: form,
      }),
      {},
    );
  }

  const remove = (bearer: string) =>
    removeRoute(
      new NextRequest('http://t/api/v1/me/avatar', {
        method: 'DELETE',
        headers: { authorization: `Bearer ${bearer}` },
      }),
      {},
    );

  const me = async (bearer: string) =>
    (await (
      await meRoute(
        new NextRequest('http://t/api/v1/me', { headers: { authorization: `Bearer ${bearer}` } }),
        {},
      )
    ).json()) as Json;

  const read = async (res: Response) => ({ status: res.status, body: (await res.json()) as Json });
  const stored = (userId: string) =>
    asAppSuperuser(db, (tx) =>
      tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { avatarUrl: true, providerPictureOffAt: true },
      }),
    );
  const fileOf = (key: string) => path.join(dir, key);
  const exists = (p: string) =>
    stat(p).then(
      () => true,
      () => false,
    );

  // ─── upload ────────────────────────────────────────────────────────

  it('THE POINT: a JPEG becomes our square WebP, metadata gone, shown by /me at once', async () => {
    const a = await player('Ана');
    const { status, body } = await read(await upload(a.bearer, await jpegWithGps()));
    expect(status).toBe(200);
    const url = body.data!.avatarUrl as string;
    expect(url).toMatch(new RegExp(`/media/avatars/${a.userId}/upload-[0-9a-f]{32}\\.webp$`));

    const row = await stored(a.userId);
    expect(row.avatarUrl).toBe(url.replace(/^.*\/media\//, ''));
    expect(row.providerPictureOffAt).toBeInstanceOf(Date);

    const bytes = await readFile(fileOf(row.avatarUrl!));
    const meta = await sharp(bytes).metadata();
    expect(meta).toMatchObject({ format: 'webp', width: 256, height: 256 });
    expect(meta.exif).toBeUndefined();
    expect(bytes.toString('latin1')).not.toContain('Secret Photographer 668');

    expect((await me(a.bearer)).data).toMatchObject({ avatarUrl: url });
  });

  it('PNG and WebP are taken too; a new picture replaces the old, whose object goes', async () => {
    const a = await player('Борис');
    const first = await read(await upload(a.bearer, await solid(300, 500).png().toBuffer()));
    expect(first.status).toBe(200);
    const firstKey = (await stored(a.userId)).avatarUrl!;
    expect(await exists(fileOf(firstKey))).toBe(true);

    const second = await read(
      await upload(a.bearer, await solid(120, 90).webp().toBuffer(), { type: 'image/webp' }),
    );
    expect(second.status).toBe(200);
    const secondKey = (await stored(a.userId)).avatarUrl!;
    expect(secondKey).not.toBe(firstKey);
    expect(await exists(fileOf(secondKey))).toBe(true);
    expect(await exists(fileOf(firstKey))).toBe(false);
    // Never enlarged: a 120×90 picture is cropped to 90×90.
    expect(await sharp(await readFile(fileOf(secondKey))).metadata()).toMatchObject({
      width: 90,
      height: 90,
    });

    // The same picture again is the same name, and it stays.
    await upload(a.bearer, await solid(120, 90).webp().toBuffer(), { type: 'image/webp' });
    expect((await stored(a.userId)).avatarUrl).toBe(secondKey);
    expect(await exists(fileOf(secondKey))).toBe(true);
  });

  it('writes the caller’s own row only', async () => {
    const a = await player('Ана');
    const b = await player('Борис');
    await upload(a.bearer, await jpegWithGps());
    expect(await stored(b.userId)).toEqual({ avatarUrl: null, providerPictureOffAt: null });
  });

  // ─── refusals ──────────────────────────────────────────────────────

  it.each([
    ['a GIF', 'GIF89a\x01\x00\x01\x00\x00\x00\x00;garbage', 'UNSUPPORTED_TYPE'],
    ['text named .jpg', 'definitely not a picture, just words', 'UNSUPPORTED_TYPE'],
    [
      'a HEIC this server cannot decode',
      Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypheic'), Buffer.alloc(64, 1)]),
      'UNREADABLE',
    ],
    ['an empty file', '', 'EMPTY'],
  ])('%s is refused by its content, and nothing is stored', async (_what, file, reason) => {
    const a = await player('Ана');
    const { status, body } = await read(await upload(a.bearer, file as Buffer | string));
    expect(status).toBe(400);
    expect(body.error).toMatchObject({ code: 'PICTURE_REFUSED', details: { reason } });
    expect(await stored(a.userId)).toEqual({ avatarUrl: null, providerPictureOffAt: null });
    expect(await exists(path.join(dir, 'avatars', a.userId))).toBe(false);
  });

  it('a body over the cap is refused before it is read', async () => {
    const a = await player('Ана');
    const res = await uploadRoute(
      new NextRequest('http://t/api/v1/me/avatar', {
        method: 'PUT',
        headers: {
          authorization: `Bearer ${a.bearer}`,
          'content-type': 'multipart/form-data; boundary=x',
          'content-length': String(9 * 1024 * 1024),
        },
        body: 'x',
      }),
      {},
    );
    const { status, body } = await read(res);
    expect(status).toBe(400);
    expect(body.error).toMatchObject({ code: 'PICTURE_REFUSED', details: { reason: 'TOO_LARGE' } });
  });

  it('no multipart, no file, no session, no storage: each refused plainly', async () => {
    const a = await player('Ана');
    const json = await uploadRoute(
      new NextRequest('http://t/api/v1/me/avatar', {
        method: 'PUT',
        headers: { authorization: `Bearer ${a.bearer}`, 'content-type': 'application/json' },
        body: JSON.stringify({ file: 'x' }),
      }),
      {},
    );
    expect((await read(json)).body.error).toMatchObject({
      code: 'PICTURE_REFUSED',
      details: { reason: 'UNSUPPORTED_TYPE' },
    });
    expect((await read(await upload(a.bearer, null))).body.error).toMatchObject({
      code: 'PICTURE_REFUSED',
    });
    expect((await upload('', await jpegWithGps())).status).toBe(401);

    delete process.env.MEDIA_STORAGE;
    const off = await read(await upload(a.bearer, await jpegWithGps()));
    expect(off.status).toBe(503);
    expect(off.body.error).toMatchObject({ code: 'MEDIA_NOT_CONFIGURED' });
  });

  // ─── remove ────────────────────────────────────────────────────────

  it('remove: the initials, the object gone, and no sign-in fetches the provider picture back', async () => {
    const a = await player('Ана');
    await upload(a.bearer, await jpegWithGps());
    const key = (await stored(a.userId)).avatarUrl!;

    const { status, body } = await read(await remove(a.bearer));
    expect(status).toBe(200);
    expect(body.data).toEqual({ avatarUrl: null });
    expect((await stored(a.userId)).avatarUrl).toBeNull();
    expect(await exists(fileOf(key))).toBe(false);
    expect((await me(a.bearer)).data).toMatchObject({ avatarUrl: null });
    // Removing twice is not an error.
    expect((await remove(a.bearer)).status).toBe(200);

    // A Google sign-in brings its picture: it is not even fetched.
    const email = (
      await asAppSuperuser(db, (tx) =>
        tx.user.findUniqueOrThrow({ where: { id: a.userId }, select: { email: true } }),
      )
    ).email;
    const fetchSpy = jest.spyOn(globalThis, 'fetch');
    try {
      await resolveProviderAccount({
        provider: 'google',
        email,
        name: 'Ана',
        picture: 'https://lh3.googleusercontent.com/a/668=s96-c',
        locale: null,
      });
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
    expect((await stored(a.userId)).avatarUrl).toBeNull();
  });

  it('the data export says where the picture came from and when the player chose it', async () => {
    const a = await player('Ана');
    await upload(a.bearer, await jpegWithGps());
    const data = await asAppSuperuser(db, (tx) => readPersonalData(tx, a.userId));
    expect(data!.profile).toMatchObject({
      avatarUrl: expect.stringMatching(/\/avatars\/.+\/upload-[0-9a-f]{32}\.webp$/),
      avatarSource: 'upload',
      pictureChosenAt: expect.any(String),
    });
  });

  // ─── report and moderation ─────────────────────────────────────────

  function report(bearer: string, playerId: string, body: unknown) {
    return reportRoute(
      new NextRequest(`http://t/api/v1/players/${playerId}/avatar/report`, {
        method: 'POST',
        headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: playerId }) },
    );
  }

  /** A moderator who belongs to no club, with REVIEW_MODERATE and a stepped-up session. */
  async function moderator() {
    const admin = await seedAccount(null, db);
    const granter = await seedAccount(null, db);
    await asAppSuperuser(db, (tx) =>
      tx.$executeRawUnsafe(
        `INSERT INTO platform_admin_grant
           (id,"userId","grantedByUserId",reason,capabilities,"expiresAt")
         VALUES ($1,$2,$3,'moderation rota',$4::"PlatformCapability"[], now() + interval '7 days')`,
        `cg${randomUUID().replace(/-/g, '').slice(0, 21)}`,
        admin,
        granter,
        `{${PlatformCapability.REVIEW_MODERATE}}`,
      ),
    );
    const { bearer } = await signInAs(db, { userId: admin, memberships: [] });
    await enrolAndStepUp(bearer);
    return bearer;
  }

  it('a reported picture is ONE PROFILE case, unreadable by app_user, and a moderator removes it', async () => {
    const a = await player('Ана');
    const b = await player('Борис');
    const c = await player('Вера');
    await upload(a.bearer, await jpegWithGps());
    const key = (await stored(a.userId)).avatarUrl!;

    // Not one's own, and not somebody with no picture.
    expect((await read(await report(a.bearer, a.userId, { reason: 'abuse' }))).body.error).toEqual(
      expect.objectContaining({ code: 'REPORT_OWN_PICTURE' }),
    );
    expect((await read(await report(a.bearer, b.userId, { reason: 'abuse' }))).body.error).toEqual(
      expect.objectContaining({ code: 'PICTURE_NOT_FOUND' }),
    );

    const first = await read(
      await report(b.bearer, a.userId, { reason: 'inappropriate', details: '<b>грозно</b>' }),
    );
    expect(first).toEqual({ status: 201, body: { data: { reported: true } } });
    await report(b.bearer, a.userId, { reason: 'inappropriate' });
    await report(c.bearer, a.userId, { reason: 'abuse' });

    // The case is about the picture: its key, which names the player too.
    const cases = await asAppSuperuser(db, (tx) =>
      tx.moderationCase.findMany({ where: { subjectType: 'PROFILE', subjectId: key } }),
    );
    expect(cases).toHaveLength(1);
    expect(cases[0]).toMatchObject({ tenantId: null, status: 'OPEN', reason: 'user_report' });

    // Platform-level: no app_user session reads it, bound to a club or not.
    const club = await seedTenant({ name: 'Bystander Club' });
    const seen = await asAppUser(db, club.tenantId, (tx) =>
      Promise.all([
        tx.moderationCase.findMany({ where: { subjectId: key } }),
        tx.contentReport.findMany({ where: { subjectId: key } }),
      ]),
    );
    expect(seen).toEqual([[], []]);
    await expectRlsIsolated(db, (tx) => tx.contentReport.findMany({ where: { subjectId: key } }));

    // The moderator sees the reported picture, the name, and the words, newest
    // first; never who.
    const mod = await moderator();
    const page = (await (
      await queueRoute(
        new NextRequest(
          `http://t/api/v1/platform/moderation/cases?${new URLSearchParams({ reason: REASON })}`,
          { headers: { authorization: `Bearer ${mod}` } },
        ),
        {},
      )
    ).json()) as { data: { items: Array<Record<string, unknown>> } };
    const item = page.data.items.find((i) => i.subject === 'PROFILE')!;
    expect(item).toMatchObject({
      caseId: cases[0]!.id,
      player: { id: a.userId, name: 'Ана', deleted: false },
      pictureUrl: expect.stringContaining(key),
      pictureSource: 'upload',
    });
    expect(item.reports).toEqual([
      { reason: 'abuse', at: expect.any(String) },
      { reason: 'inappropriate — грозно', at: expect.any(String) },
    ]);
    expect(JSON.stringify(item)).not.toContain(b.userId);
    expect(JSON.stringify(item)).not.toContain(c.userId);

    const decided = await resolveRoute(
      new NextRequest(`http://t/api/v1/platform/moderation/message-cases/${cases[0]!.id}/resolve`, {
        method: 'POST',
        headers: { authorization: `Bearer ${mod}`, 'content-type': 'application/json' },
        body: JSON.stringify({ decision: 'REJECT', note: 'offensive picture, removed' }),
      }),
      { params: Promise.resolve({ id: cases[0]!.id }) },
    );
    const resolved = await read(decided);
    expect(resolved.status).toBe(200);
    expect(resolved.body.data).toEqual({
      caseId: cases[0]!.id,
      status: 'REJECTED',
      removed: 'picture',
    });
    const after = await stored(a.userId);
    expect(after.avatarUrl).toBeNull();
    expect(after.providerPictureOffAt).toBeInstanceOf(Date);
    expect(await exists(fileOf(key))).toBe(false);

    // Nothing left to report.
    await expect(
      reportPlayerAvatar({ userId: c.userId, playerId: a.userId, report: { reason: 'abuse' } }),
    ).rejects.toMatchObject({ code: 'PICTURE_NOT_FOUND' });
  });

  /** The platform queue's PROFILE items, as a moderator reads them. */
  async function pictureCases(mod: string) {
    const page = (await (
      await queueRoute(
        new NextRequest(
          `http://t/api/v1/platform/moderation/cases?${new URLSearchParams({ reason: REASON })}`,
          { headers: { authorization: `Bearer ${mod}` } },
        ),
        {},
      )
    ).json()) as { data: { items: Array<Record<string, unknown>> } };
    return page.data.items.filter((i) => i.subject === 'PROFILE');
  }

  const decide = (mod: string, caseId: string, decision: 'APPROVE' | 'REJECT') =>
    resolveRoute(
      new NextRequest(`http://t/api/v1/platform/moderation/message-cases/${caseId}/resolve`, {
        method: 'POST',
        headers: { authorization: `Bearer ${mod}`, 'content-type': 'application/json' },
        body: JSON.stringify({ decision, note: 'picture decision, by the rules' }),
      }),
      { params: Promise.resolve({ id: caseId }) },
    );

  it('a new picture is a new case: its reports only, and one who reported the old one reports it again', async () => {
    const a = await player('Ана');
    const b = await player('Борис');
    await upload(a.bearer, await jpegWithGps());
    const first = (await stored(a.userId)).avatarUrl!;
    await report(b.bearer, a.userId, { reason: 'abuse', details: 'old picture' });

    const mod = await moderator();
    const [old] = await pictureCases(mod);
    expect((await read(await decide(mod, old!.caseId as string, 'APPROVE'))).status).toBe(200);

    // A new picture, and the same person reports it: their words are on it.
    await upload(a.bearer, await other());
    const second = (await stored(a.userId)).avatarUrl!;
    expect(second).not.toBe(first);
    expect(
      (await read(await report(b.bearer, a.userId, { reason: 'inappropriate', details: 'new' })))
        .status,
    ).toBe(201);

    const open = await pictureCases(mod);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({
      pictureUrl: expect.stringContaining(second),
      reports: [{ reason: 'inappropriate — new', at: expect.any(String) }],
    });
    const subjects = await asAppSuperuser(db, (tx) =>
      tx.moderationCase.findMany({
        where: { subjectType: 'PROFILE', subjectId: { in: [first, second] } },
        select: { subjectId: true, status: true },
        orderBy: { createdAt: 'asc' },
      }),
    );
    expect(subjects).toEqual([
      { subjectId: first, status: 'APPROVED' },
      { subjectId: second, status: 'OPEN' },
    ]);
  });

  it('a picture changed between the report and the decision: REJECT removes nothing, the new one stays', async () => {
    const a = await player('Ана');
    const b = await player('Борис');
    await upload(a.bearer, await jpegWithGps());
    await report(b.bearer, a.userId, { reason: 'inappropriate' });

    const mod = await moderator();
    const [item] = await pictureCases(mod);
    expect(item!.pictureUrl).not.toBeNull();

    // The player changes it after the moderator loaded the card.
    await upload(a.bearer, await other());
    const unjudged = (await stored(a.userId)).avatarUrl!;

    // The card now says the reported picture is gone.
    const [now] = await pictureCases(mod);
    expect(now).toMatchObject({ caseId: item!.caseId, pictureUrl: null, pictureSource: null });

    const resolved = await read(await decide(mod, item!.caseId as string, 'REJECT'));
    expect(resolved.status).toBe(200);
    expect(resolved.body.data).toEqual({
      caseId: item!.caseId,
      status: 'REJECTED',
      removed: null,
    });
    expect((await stored(a.userId)).avatarUrl).toBe(unjudged);
    expect(await exists(fileOf(unjudged))).toBe(true);
  });

  describe('per-account limits', () => {
    const previous = process.env.RATE_LIMIT_ENABLED;
    beforeEach(() => {
      process.env.RATE_LIMIT_ENABLED = '1';
    });
    afterEach(async () => {
      if (previous === undefined) delete process.env.RATE_LIMIT_ENABLED;
      else process.env.RATE_LIMIT_ENABLED = previous;
      await clearAllRateLimits();
    });

    it('the 11th upload in an hour is 429 RATE_LIMITED', async () => {
      const a = await player('Ана');
      const small = await solid(64, 64).png().toBuffer();
      for (let i = 0; i < 10; i++) {
        expect((await upload(a.bearer, small, { type: 'image/png' })).status).toBe(200);
      }
      const { status, body } = await read(await upload(a.bearer, small, { type: 'image/png' }));
      expect(status).toBe(429);
      expect(body.error).toMatchObject({ code: 'RATE_LIMITED' });
    });

    it('the 11th picture report in a day is 429 RATE_LIMITED', async () => {
      const a = await player('Ана');
      const b = await player('Борис');
      await upload(a.bearer, await jpegWithGps());
      for (let i = 0; i < 10; i++) {
        expect((await report(b.bearer, a.userId, { reason: 'abuse' })).status).toBe(201);
      }
      const { status, body } = await read(await report(b.bearer, a.userId, { reason: 'abuse' }));
      expect(status).toBe(429);
      expect(body.error).toMatchObject({ code: 'RATE_LIMITED' });
    });
  });

  it('a player who blocked the reporter is not found, as for the card', async () => {
    const a = await player('Ана');
    const b = await player('Борис');
    await upload(a.bearer, await jpegWithGps());
    await asAppSuperuser(db, (tx) =>
      tx.userBlock.create({ data: { blockerId: a.userId, blockedId: b.userId } }),
    );
    const res = await read(await report(b.bearer, a.userId, { reason: 'abuse' }));
    expect(res.status).toBe(404);
    expect(res.body.error).toMatchObject({ code: 'PLAYER_NOT_FOUND' });
  });
});
