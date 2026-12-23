import { execFileSync } from 'node:child_process';

import { prismaTestClient } from '../helpers/db';
import { asAppSuperuser } from '../helpers/rls';

/**
 * deploy/rollback/p100-park.sql leaves no notice case, and none of the two
 * notice emails, for the pre-P100 image to choke on, and p100-unpark.sql
 * gives them back whole (#715).
 */

const db = prismaTestClient();

function run(file: string): void {
  execFileSync('npx', ['prisma', 'db', 'execute', '--file', file], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

const rows = () =>
  db.$queryRawUnsafe<Array<{ t: string; n: number }>>(
    `SELECT 'case:' || "subjectType"::text AS t, count(*)::int AS n FROM "moderation_case" GROUP BY 1
     UNION ALL
     SELECT 'mail:' || "kind"::text, count(*)::int FROM "email_outbox" GROUP BY 1
     ORDER BY 1`,
  );

describe('rolling back past P100', () => {
  it('parks every notice case and notice email, and unparks them whole', async () => {
    await asAppSuperuser(db, async (tx) => {
      await tx.moderationCase.createMany({
        data: [
          { subjectType: 'ILLEGAL_CONTENT_NOTICE', subjectId: 'n1', reason: 'dsa_notice' },
          { subjectType: 'CHAT_MESSAGE', subjectId: 'm1', reason: 'user_report' },
        ],
      });
      await tx.emailOutbox.createMany({
        data: [
          {
            userId: null,
            kind: 'NOTICE_RECEIVED',
            category: 'notice',
            dedupeKey: 'notice:n1:received',
            locale: 'bg',
            subject: 's',
            text: 't',
            refType: 'illegal_content_notice',
            refId: 'n1',
          },
          {
            userId: null,
            kind: 'CONTACT_REQUEST',
            category: 'contact',
            dedupeKey: 'contact:c1',
            locale: 'bg',
            subject: 's',
            text: 't',
          },
        ],
      });
    });
    const before = await rows();

    run('deploy/rollback/p100-park.sql');
    run('deploy/rollback/p100-park.sql');
    // Everything else is left exactly where it was.
    expect((await rows()).map((r) => r.t)).toEqual(['case:CHAT_MESSAGE', 'mail:CONTACT_REQUEST']);

    run('deploy/rollback/p100-unpark.sql');
    expect(await rows()).toEqual(before);
  });
});
