import { type NextRequest, NextResponse } from 'next/server';
import { PlatformCapability } from '@prisma/client';

import { resolveNoticeCase } from '@/app-layer/usecases/illegal-content-notices';
import { asPlatformAdmin } from '@/app/api/v1/_lib/bind';
import { contextFromRequest } from '@/app/api/v1/_lib/context';
import { defineV1Route } from '@/app/api/v1/_lib/define-route';
import { ok } from '@/app/api/v1/_lib/envelope';
import { checkPlatformReason } from '@/app/api/v1/_lib/platform-reason';
import { ValidationError } from '@/lib/errors/types';
import { getRequestId } from '@/lib/observability/context';

/**
 * POST /api/v1/platform/moderation/notice-cases/{id}/resolve — a moderator
 * decides a notice of illegal content (#715, DSA Art. 16).
 *
 * The sibling of `message-cases/{id}/resolve`: its own route so the audit row
 * names what was decided (PLATFORM_NOTICE_KEPT / _REMOVED) before the work
 * reads the case, as the binding requires. It refuses any other kind of case
 * with CASE_NOT_FOUND.
 *
 *   APPROVE  the content stays: the notice is not upheld
 *   REJECT   the content was removed, or access to it restricted
 *
 * Either way the case closes and, when the sender gave an address, they are
 * told the decision, that a person made it, and how to object. The route
 * removes nothing itself: the moderator does that with the content's own
 * tools first, and the note says what was done.
 *
 * Same capability (REVIEW_MODERATE), same step-up, same note: the note is the
 * case's `resolutionNote` and the audit row's reason, 12 characters at least.
 * The sender never sees it.
 */
type Decision = 'APPROVE' | 'REJECT';

async function handler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await contextFromRequest(req, {
    requestId: getRequestId(),
    platformRoute: true,
  });

  if (!ctx.userId) {
    return NextResponse.json(
      {
        error: {
          code: 'UNAUTHORIZED',
          message: 'Authentication required.',
          requestId: getRequestId(),
        },
      },
      { status: 401 },
    );
  }

  const body = (await req.json().catch(() => null)) as {
    decision?: unknown;
    note?: unknown;
  } | null;

  const decision = body?.decision;
  if (decision !== 'APPROVE' && decision !== 'REJECT') {
    throw new ValidationError('`decision` must be "APPROVE" or "REJECT"', { field: 'decision' });
  }

  const stated = checkPlatformReason(typeof body?.note === 'string' ? body.note : '', '`note`');
  if (!stated.ok) return stated.response;

  const moderatorUserId = ctx.userId;
  const approve = (decision as Decision) === 'APPROVE';

  const resolution = await asPlatformAdmin(
    ctx,
    {
      capability: PlatformCapability.REVIEW_MODERATE,
      action: approve ? 'PLATFORM_NOTICE_KEPT' : 'PLATFORM_NOTICE_REMOVED',
      reason: stated.reason,
      entity: 'ModerationCase',
      entityId: id,
      subjectTenantId: null,
      detailsJson: { decision },
    },
    (db) => resolveNoticeCase(db, { caseId: id, moderatorUserId, approve, note: stated.reason }),
  );

  return ok(resolution);
}

export const POST = defineV1Route(handler);
