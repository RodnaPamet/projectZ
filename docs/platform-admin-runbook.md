# Platform admin: break-glass runbook

Platform authority is a row in `platform_admin_grant`. It expires on its own, it
cannot be extended, and there is **no way to grant it through the app**. Those are
deliberate choices with a cost, and this document is that cost written down.

Read this before you need it. The situation it covers is one where you are already
having a bad night.

---

## What a grant is

| Property                         | Enforced by                                          |
| -------------------------------- | ---------------------------------------------------- |
| expires, at most 90 days out     | `CHECK platform_admin_grant_expiry_cap`              |
| cannot be granted to yourself    | `CHECK platform_admin_grant_no_self_grant`           |
| needs a reason of 12+ characters | `CHECK platform_admin_grant_reason_stated`           |
| at least one capability          | `CHECK platform_admin_grant_capabilities_nonempty`   |
| one live grant per person        | `platform_admin_grant_one_live_idx` (partial unique) |
| immutable except one revocation  | `platform_admin_grant_immutable_trg`                 |

All six are in the **database**, not in application code. You cannot work around
them from the app, and neither can an attacker who takes over an admin session.

Every use writes a row to `platform_audit_entry`, which is append-only and whose
attribution trigger refuses any row not matching the admin bound on that
transaction. You cannot act as platform admin without leaving a record, and you
cannot edit the record afterwards.

---

## Running the commands at all

Every command below is `npm run grant:platform-admin -- …`, and the `--` is
required: it is what passes the flags to the script rather than to npm.

An earlier version of this document said `tsx scripts/grant-platform-admin.ts`.
**That fails with `command not found`** — `tsx` is a local devDependency, not on
`PATH` and not installed globally. Which is the worst possible bug for a
break-glass runbook to have, since the first time anybody finds out is the one
night they need it. Verified by running it.

If you are somewhere `npm` is unavailable, `npx tsx scripts/grant-platform-admin.ts`
is the equivalent.

## Granting

Needs `DIRECT_DATABASE_URL` — the **owner** connection. That credential is
strictly more authority than any grant it issues, which makes whoever holds it
the real bar for platform access.

```bash
npm run grant:platform-admin -- \
  --user alice@playerz.bg \
  --granted-by bob@playerz.bg \
  --capabilities TENANT_READ,AUDIT_READ \
  --expires 2026-11-01 \
  --reason "incident response rota Q4"
```

Nothing has a default. A default expiry becomes the expiry everybody uses, and a
default reason is no reason at all.

`--granted-by` must be a **different** real account. The database refuses a
self-grant, so the first grant is two-party by construction and nobody can
bootstrap themselves.

### Capabilities

| Capability        | Status                                                     |
| ----------------- | ---------------------------------------------------------- |
| `TENANT_READ`     | read any club's operational data                           |
| `AUDIT_READ`      | read any club's audit log                                  |
| `USER_READ`       | read user records across clubs                             |
| `TENANT_SUSPEND`  | suspend, close or reopen a club (#254) — an enabled write  |
| `REVIEW_MODERATE` | work the review moderation queue — an enabled write        |
| `CLUB_FEE_MANAGE` | set a club's fee and free period (#372) — an enabled write |
| `CONTACT_READ`    | read the landing page's club enquiries (#369)              |
| `COACH_APPROVE`   | decide who may teach (#545) — an enabled write             |

**Every write needs a second factor (#262).** A write capability is usable only
from a session that has stepped up with its holder's authenticator in the last
**15 minutes** — see [Two-step verification](#two-step-verification) below. A
grant holder who has not enrolled cannot use a write capability at all. Reads
(`TENANT_READ`, `AUDIT_READ`, `USER_READ`) need no step-up.

`TENANT_SUSPEND` was refused outright until the owner decided to ship club
suspension (#254, 2026-10-13). It is now an enabled write on the terms in
[Suspending a club](#suspending-a-club). Any write capability added later is
still refused until it is enabled by name in `STEP_UP_PLATFORM_WRITES`.

`REVIEW_MODERATE` is that decision, made once, for one narrow write (#228): a club
must not moderate reviews of itself, so platform moderators work the queue. It is
enabled by name in `STEP_UP_PLATFORM_WRITES` (`src/lib/platform/capabilities.ts`),
which states the terms — it changes a review's visibility and the venue rating
computed from it, deletes nothing, and audits every decision with the moderator's
own note. Until #262 it was the one write admitted without a second factor; that
exception has ended, and the "writes without MFA" list no longer exists at all.
Every other write, present or future, is still refused unless it is added there
too.

### Club fees and invoicing (#372)

The owner invoices each club monthly from `/platform/fees`, outside playerz. The
page needs `TENANT_READ` to read, and `CLUB_FEE_MANAGE` to change a club's terms;
grant both to whoever invoices:

```bash
npm run grant:platform-admin -- \
  --user owner@playerz.bg \
  --granted-by bob@playerz.bg \
  --capabilities TENANT_READ,CLUB_FEE_MANAGE \
  --expires 2026-12-31 \
  --reason "monthly club fee invoicing Q4"
```

`CLUB_FEE_MANAGE` is a write: like `REVIEW_MODERATE`, it is enabled by name in
`STEP_UP_PLATFORM_WRITES` and needs a step-up from the last 15 minutes. It sets
two things per club, the fee percentage (0–30, two decimals) and the first day
the fee is charged (the free period ends the day before). A change applies to
bookings completed AFTER it; every fee line already written keeps its rate. It
is audited twice, `PLATFORM_CLUB_FEE_TERMS_SET` here and
`CLUB_FEE_TERMS_CHANGED` in the club's own log with the terms before and after.
New clubs get the same two values from the onboarding spec
(`docs/onboarding/runbook.md`).

The page asks for a reason first, written with every read. For each club it shows
the month's online bookings played, their revenue, the fee due and the free
period, with a link to the statement as the club sees it and its CSV. The same
over HTTP:

```
GET /api/v1/platform/fees?month=2026-10&reason=<why>
GET /api/v1/platform/fees/{clubId}/statement?month=2026-10&reason=<why>
GET /api/v1/platform/fees/{clubId}/statement/csv?month=2026-10&reason=<why>
PUT /api/v1/platform/fees/{clubId}/terms   {"feePercent":"10","feeStartsOn":"2027-01-01","reason":"…"}
```

**After the first deploy of #372**, write the lines for bookings completed before
it (the sweep repairs only the last 7 days by itself). It is idempotent; run the
dry run first:

```bash
npm run backfill:club-fees -- --dry-run
npm run backfill:club-fees
```

### Moderating reviews

Give moderators `REVIEW_MODERATE` alone — it does not need, and should not bring,
`TENANT_READ`:

```bash
npm run grant:platform-admin -- \
  --user moderator@playerz.bg \
  --granted-by bob@playerz.bg \
  --capabilities REVIEW_MODERATE \
  --expires 2026-12-31 \
  --reason "review moderation rota Q4"
```

**The moderator must then enrol a second factor** — `/platform/security`, within
15 minutes of signing in (see below). Until they do, the queue answers
`MFA_ENROLMENT_REQUIRED` and shows nothing.

The queue is the page `/platform/moderation`. It asks for a code from the
moderator's authenticator first (a step-up, good for 15 minutes on that device),
then for a reason once (written
with every page it loads) and a note for every decision (kept on the case as the
answer to "why", and written as the audit reason). The same two operations exist
over HTTP for tooling:

```
GET  /api/v1/platform/moderation/cases?reason=<why>[&cursor=<opaque>]
POST /api/v1/platform/moderation/cases/{id}/resolve   {"decision":"APPROVE"|"REJECT","note":"…"}
```

Both answer `403 STEP_UP_REQUIRED` until the calling session has stepped up
(`POST /api/v1/me/mfa/step-up {"code":"123456"}`), and again once its 15 minutes
are up.

**Why the queue fills up.** Every review with text is classified by the Claude API
before it is shown. When `ANTHROPIC_API_KEY` is unset, or the API is down, the
review is held for a human rather than published unchecked — so without a key,
every text review lands here. Star-only reviews are never queued.

**Reviews of coaches (#551)** sit in the same queue, headed «Отзив за треньор:
<name>» with the club the lesson was at. They are decided the same way, with the
same capability: approving publishes it on the coach's page and in their rating,
rejecting hides it. A coach cannot remove a review of themselves; they can
report it, and the report lands here. A review its author deletes leaves the
queue on its own (its case is closed as deleted).

### Approving coaches (#545)

The module as a whole (switching it on, certificates, what a coach is sent) is
`docs/coaches.md`.

A coach fills in a profile and uploads a certificate; the platform owner
approves or declines. Give whoever does this `COACH_APPROVE`. Nothing else
implies it, and it should not travel with capabilities it does not need:

```bash
npm run grant:platform-admin -- \
  --user owner@playerz.bg \
  --granted-by bob@playerz.bg \
  --capabilities COACH_APPROVE \
  --expires 2026-12-31 \
  --reason "approving the pilot's coaches"
```

A grant is immutable, so someone who already holds one is **revoked and granted
again** with the full list they should now have (see [Revoking](#revoking)).

**They must then enrol a second factor** at `/platform/security`. `COACH_APPROVE`
is a write capability, and it is also the only way anybody but the coach reads
the certificate, so the reads need the step-up as much as the decision does.
Until then the page answers `MFA_ENROLMENT_REQUIRED` and shows nothing.

The queue is the page `/platform/coaches`: a reason once, then the profiles that
are waiting, oldest first; the approved and the declined are one switch away.
Each card is everything needed to decide, except the certificate.

- **The certificate** is a personal document. It is stored sealed, in the
  database, and is never shown to a club, a player, or back to the coach.
  "Изтегли сертификата" downloads it, and **every download writes an audit row**
  naming the admin and the coach (`PLATFORM_COACH_CERTIFICATE_OPEN`). Do not keep
  the downloaded file: it is deleted here when the coach is removed or deletes
  their account, and a copy on a laptop is not.
- **Одобри** approves. The note stays in the audit trail.
- **Откажи** declines. **The coach is shown the note and receives it by email**,
  so write it to them: what to correct. They may send the profile again.
- **Спри треньора**, on an approved coach, declines the profile, **deletes the
  certificate** and ends the coach's links to venues. **It also cancels every
  lesson the coach has not yet started** (#549): the courts are released, and
  each player is told by bell and email that the lesson is off because the
  coach no longer teaches on the platform. The card says how many lessons that
  is, and the removal asks once more before it does it. A lesson already under
  way is left to finish. Each cancellation is on the club's own record as
  "Cancelled by the platform", by the admin who removed the coach.

The coach is told every outcome in the bell and by email. When
`CONTACT_INBOX_EMAIL` is set, that inbox gets one line each time a profile is
sent; it names nobody.

The same over HTTP:

```
GET  /api/v1/platform/coaches?reason=<why>[&status=SUBMITTED|APPROVED|DECLINED][&cursor=<opaque>]
GET  /api/v1/platform/coaches/{userId}?reason=<why>
GET  /api/v1/platform/coaches/{userId}/certificate?reason=<why>
POST /api/v1/platform/coaches/{userId}/decision   {"decision":"APPROVE"|"DECLINE"|"REMOVE","note":"…"}
```

A profile can only become approved or declined inside a platform admin's
audited transaction: the database refuses it from any other writer (P72), the
coach's own included.

---

## Two-step verification

Every cross-club **write** — today, the moderation queue — needs a fresh proof
from the admin's authenticator app, bound to the session that made it (#262).

| Property                                    | Where it is enforced                                     |
| ------------------------------------------- | -------------------------------------------------------- |
| TOTP seed is ciphertext at rest             | `encryptField` + CHECK `app_user_mfa_secret_is_envelope` |
| a step-up lasts 15 minutes, not sliding     | `MFA_STEP_UP_WINDOW_SECONDS`, read in the binding        |
| a step-up belongs to one session            | `user_session.mfaVerifiedAt`, checked in the write's tx  |
| a code is accepted once (no replay)         | `app_user.mfaLastUsedStep`, conditional UPDATE           |
| a recovery code is spent once               | `mfa_recovery_code.usedAt`, conditional UPDATE           |
| 5 guesses / 15 min (+5 min lockout), 50/day | `MFA_VERIFY_LIMIT`, `MFA_VERIFY_DAILY_LIMIT`, per user   |
| every attempt is recorded, append-only      | `account_security_event`, `…_append_only_trg`            |

### How an admin enrols

1. Hold a live grant (any capability). Enrolment is closed to everyone else.
2. **Sign in afresh**, then open `/platform/security` within 15 minutes. The
   first enrolment is trust-on-first-use, so a session older than that is
   refused with "sign out and sign in again" — a stolen cookie alone cannot
   plant an authenticator on an admin who has not enrolled yet.
3. "Start setup" shows the key. On a phone, "Open in authenticator app" adds it
   directly; on a laptop, type the key into the app as a time-based account.
4. Type the six-digit code the app shows. Two-step verification is now on, the
   session is stepped up, and **ten recovery codes are shown once**. Save them.

Over HTTP: `POST /api/v1/me/mfa/enrolment`, then
`POST /api/v1/me/mfa/enrolment/confirm {"code":"123456"}`.

An enrolled admin cannot re-enrol from the app — swapping in a new phone would
let a stolen, stepped-up session replace the owner's authenticator with its own.
A new phone is an operator reset (below). Recovery codes can be regenerated from
`/platform/security` after a step-up; every old code stops working.

### Recovering a locked-out admin

Lost phone **and** no recovery codes left. This is an ops procedure on the owner
connection (`DIRECT_DATABASE_URL`), and it has one step nothing can automate:
**confirm it is really them** — a call on a number you already had, in person,
or through the second person who issued their grant. A reset hands two-step
verification to whoever enrols next, so a reset requested by a stranger who
sounds like the admin is the attack.

Then, in one transaction:

```sql
BEGIN;

-- 1. Who, exactly. One row, or stop.
SELECT id, email, "mfaEnabledAt" FROM app_user WHERE email = 'alice@playerz.bg';

-- 2. Turn the factor off and void every code.
UPDATE app_user
   SET "mfaSecret" = NULL, "mfaEnabledAt" = NULL, "mfaLastUsedStep" = NULL
 WHERE id = '<id from step 1>';
DELETE FROM mfa_recovery_code WHERE "userId" = '<id>';

-- 3. Sign them out everywhere, which also ends every step-up they hold.
--    (A stepped-up session would already be refused — the binding checks
--    mfaEnabledAt as well — but a reset should leave nothing behind.)
UPDATE user_session SET "revokedAt" = now()
 WHERE "userId" = '<id>' AND "revokedAt" IS NULL;

-- 4. Say who did it and why. The log is append-only; this row is permanent.
INSERT INTO account_security_event (id, "userId", action, "detailsJson")
VALUES (gen_random_uuid()::text, '<id>', 'MFA_RESET_BY_OPERATOR',
        jsonb_build_object('operator', 'bob@playerz.bg',
                           'reason',   'lost phone, identity confirmed by call 2026-10-03'));

COMMIT;
```

They then sign in and enrol again, as above, within 15 minutes of signing in.

If the reset is because the admin may be **compromised** rather than locked out,
revoke their grant first (see [Revoking](#revoking)) and reset afterwards.

### Reading the security log

```sql
SELECT "createdAt", "userId", action, "userSessionId", "ipAddress", "detailsJson"
  FROM account_security_event
 ORDER BY "createdAt" DESC
 LIMIT 50;
```

`MFA_STEP_UP_FAILED` in a burst, or `MFA_STEP_UP_RATE_LIMITED` at all, is
somebody guessing codes on a live session of that account — treat it as a
compromised session: revoke the grant, then sign the account out everywhere.
`MFA_RECOVERY_CODE_USED` that the admin does not recognise means their codes
have leaked.

---

## Who holds authority right now

```bash
npm run grant:platform-admin -- --list
```

Needs no `--granted-by` and no `--reason`: reading is not an act that needs
justifying or a second party.

Start here. The audit query at the bottom of this document records **actions** —
every grant and revocation ever — and reconstructing current state from a log of
mutations is the arithmetic you should not be doing at 03:00. `--list` also marks
a grant that has **lapsed but not been revoked**, which is the trap the section
below covers.

## Revoking

```bash
npm run grant:platform-admin -- \
  --revoke alice@playerz.bg \
  --granted-by bob@playerz.bg \
  --reason "rota ended"
```

**Takes effect on their next request.** The grant is re-read from the database
every time and is never cached in a token, so there is no window where a revoked
admin keeps working until something expires.

This is the fast path during a suspected compromise. Use it first and ask
questions afterwards — a revoked grant costs one CLI call to reissue.

**You can do this alone.** `--granted-by` here records who revoked, and it may be
yourself; the two-party rule applies to issuing authority, not to taking it away.
Nothing about revocation should wait for a second person.

---

## When a grant lapses mid-incident

The failure this runbook exists for.

`warn-expiring-platform-grants` runs daily and logs `platform grant expiring`
with `hoursRemaining` inside a 7-day horizon. If you are reading this _because_
a grant already lapsed, that warning was missed.

**What you will see:** the platform route returns 403 with no explanation, and it
will look like the route is broken rather than like your authority ended.

**What NOT to do:** open a `psql` prompt and edit the row. Two reasons, both
concrete rather than moralising:

1. `platform_admin_grant_immutable_trg` will refuse you. You cannot move
   `expiresAt` or widen `capabilities` — by design, because otherwise the 90-day
   cap is advisory.
2. The lapsed grant still occupies the one-live-grant slot, so a new grant will
   be refused by the partial unique index until the old one is revoked. Working
   around that means dropping a constraint, and a constraint dropped at 03:00
   does not get put back.

**What to do — two commands, in this order:**

```bash
# 1. revoke the lapsed grant to free the slot
npm run grant:platform-admin -- \
  --revoke alice@playerz.bg --granted-by bob@playerz.bg \
  --reason "lapsed during incident 2026-09-25"

# 2. issue a short one
npm run grant:platform-admin -- \
  --user alice@playerz.bg --granted-by bob@playerz.bg \
  --capabilities TENANT_READ --expires <tomorrow> \
  --reason "incident 2026-09-25 — expires tomorrow"
```

Make the incident grant **short**. An incident grant with a 90-day expiry is how
a temporary permission becomes permanent.

A bare `YYYY-MM-DD` means the **end** of that day, UTC. It used to mean the start
— so `--expires <tomorrow>` typed at 23:30 produced a thirty-minute grant, and
`--expires 2026-11-01` from Sofia expired at 02:00 local, dead for the working day
it was meant to cover. Both measured. Pass a full ISO timestamp if you want a
precise instant; the CLI warns if the window is under two hours, because the
expiry job runs daily and cannot warn about a grant that short.

**Only the second command is two-party.** `--revoke` is not: the no-self-grant
CHECK applies to issuing a grant, not to ending one, so one person can revoke —
including revoking their own grant. Verified by doing it.

That distinction matters more than it sounds. An earlier version of this document
said both commands needed two people, which would have told a lone on-call they
were blocked from **revocation** — the fast path during a suspected compromise,
and the one thing you should never hesitate over. Revoke first, alone, and find a
second person afterwards for the reissue.

So: revoking needs one person with `DIRECT_DATABASE_URL`. Reissuing needs that
person plus somebody else to name as `--granted-by`. Worth knowing **before** the
incident which of those you can reach.

---

## If nobody can grant

The honest answer: you are blocked, and that is the trade you accepted when you
chose CLI-only granting over an in-app route.

The reasoning still holds while you are blocked: with an in-app grant path, a
stolen admin session mints a second admin and survives revocation of the first.
The compromise becomes self-healing. Without one, it is bounded by the single
grant it holds.

What to do about it is an **organisational** fix, not a technical one — make sure
at least two people who can be the granter, and at least one who holds
`DIRECT_DATABASE_URL`, are reachable out of hours. If that is not true today,
fix it now rather than during the next incident.

---

## Reading the audit trail

```sql
SELECT "createdAt", "actorUserId", action, capability, "subjectTenantId", reason,
       "detailsJson"
  FROM platform_audit_entry
 ORDER BY "createdAt" DESC
 LIMIT 50;
```

`detailsJson` is in that list deliberately. For `PLATFORM_GRANT_ISSUED` and
`PLATFORM_GRANT_REVOKED` the `capability` column holds only the **first** of the
grant's capabilities — it is a single-valued enum column and a grant may carry
several. Reading `capability` alone on a lifecycle row tells you `TENANT_READ`
about a grant that also carried `AUDIT_READ`. The full list is in
`detailsJson.capabilities` / `detailsJson.revokedCapabilities`, which is
authoritative for those two actions.

For every other action the row describes one capability being exercised, and
`capability` is exactly right.

`PLATFORM_GRANT_ISSUED` and `PLATFORM_GRANT_REVOKED` are written by the CLI;
everything else is written by `runAsPlatformAdmin` before the work it describes.

A club does **not** see platform access in its own audit log — an owner decision.
So a club cannot distinguish "nobody looked" from "somebody listed every club
including mine". If a customer contract ever requires that disclosure, the shape
of the answer changes and so does the schema.

---

## Reading it over HTTP

The SQL above is the break-glass path and needs a database shell. There are now
two routes, for when you have a session and not a psql prompt:

```
GET /api/v1/platform/audit?reason=<why>[&cursor=<opaque>]     needs AUDIT_READ
GET /api/v1/platform/tenants?reason=<why>[&cursor=<opaque>]   needs TENANT_READ
```

Three things to know before you use them.

**`reason` is required**, at least 12 characters, and it is written verbatim
into the row. There is no default: a reason the server invented would satisfy
the minimum and tell whoever reads the row in six months nothing. Send the
ticket number.

**Reading the audit log writes to the audit log.** Every page of every read
leaves its own `PLATFORM_AUDIT_READ` row. That is deliberate — an audit reader
that exempted itself could not answer "who has been looking at who looked at
what" — so expect your own reads in the results, and expect the table to grow
while you page.

**Follow `nextCursor` to the end.** The audit route returns 50 rows a page and
the tenant route 100. `{"data": {"items": [...], "nextCursor": "..."}}`; keep
going until `nextCursor` is `null`, passing the value back verbatim. A partly
read audit log looks exactly like a complete one, which is the failure the
cursor exists to prevent.

Rows written while you are paging sort above your cursor (newest first), so a
busy platform does not shift the boundaries underneath you.

A read with no live grant is `403 PLATFORM_AUTHORITY_REQUIRED`; a live grant
missing the capability is `403 PLATFORM_CAPABILITY_REQUIRED`. Neither says what
is missing — check your own grant with
`npm run grant:platform-admin -- --list`.

## Accounts the kinds migration left undecided (#263)

Every account is one kind: a player, a club account (exactly one club), or a
coach. The p37 migration decided almost every account from what it held — one
club role made it a club account and ended its player memberships — and left
two shapes alone on the owner's instruction: **club roles at two or more
clubs**, and **a coach role** (beside a club role, or on its own, since only
the coach flow may create a coach account). Those have `accountKind` NULL.

```bash
npm run report:undecided-accounts
npm run report:undecided-accounts -- --json
```

Read-only: the script opens a `READ ONLY` transaction. It derives the list from
memberships, not from the NULL, so it answers the same before the migration
(what would be undecided) and after (what is — every row should then say
`kind=NULL`).

An undecided account keeps the access it had and gains nothing: it cannot book,
accept an invitation or be made an owner until someone decides which account it
is. Settle one with the owner connection: expire or suspend the memberships that
should not stay, then set the kind. The database refuses a kind the remaining
ACTIVE memberships do not fit (`account_kind_membership_trg`), so a mistake is
an error rather than a mixed account.

## Deleting an account on request (#370)

A player or a coach deletes their own account on `/me/profile` ("Изтриване на
профила"). This section is for everyone else: a person who asks by email
because they can no longer sign in. A club account cannot delete itself
(owner decision 3) and asks through the landing page's contact form, but the
script refuses it too until club retirement exists (#459, below).

**First, make sure it is them.** Deletion is immediate and cannot be undone.
Answer the request at the address the account signs in with, and act only on
a reply from that address, or on a request made in person to someone who knows
them. A request from any other address is somebody else asking.

Then, with the owner connection (`DIRECT_DATABASE_URL`). **Without
`--confirm` the script is a dry run**: it runs the whole deletion, rolls it
back, and prints the account it found (id, kind, name, created), every row it
would change, and any credit the person would lose at a club. Check that this
is the person who asked. Then delete, confirming the id the dry run printed:

```bash
npm run delete:account -- --email maria@example.bg
npm run delete:account -- --email maria@example.bg --confirm <account id>
```

`--confirm` must name the account the address leads to. If the address in the
second command is not the one from the first (a typo, or another request),
nothing is deleted and the script says so; run the dry run for it again.

On the VM the runtime image has no `npx`, so the script runs in the migrator
image, as club onboarding does (docs/onboarding/runbook.md). The env file
supplies `DIRECT_DATABASE_URL`:

```bash
sudo docker run --rm --network playerz_internal --env-file /opt/playerz/.env -w /app \
  playerz-migrator:local npx tsx scripts/delete-account.ts --email maria@example.bg

sudo docker run --rm --network playerz_internal --env-file /opt/playerz/.env -w /app \
  playerz-migrator:local npx tsx scripts/delete-account.ts --email maria@example.bg --confirm <account id>
```

The real run is the same code as the button on `/me/profile`
(`deleteAccount` in `src/app-layer/usecases/account-deletion.ts`), in one
transaction. What it does to each table, and why, is
`src/lib/account/deletion-plan.ts`. In short:

- every session of the account is signed out at once;
- the person's data is deleted: profile, sports, devices, notifications, email,
  reviews (the ratings are recomputed), invite links, memberships, the club's
  notes on them, and the copy of their profile picture in the media bucket
  (#458, once the rows are gone; the script prints `media.avatars`);
- their bookings stay in the clubs' records as "Изтрит потребител", because the
  clubs' statements and the platform fee are computed from them;
- unused credit at a club is lost (owner decision: warn, then allow). The dry
  run lists it; tell the person before you confirm;
- the account row stays as a tombstone with no address. Signing in again with
  the same Google or Facebook address creates a new, empty account, with one
  exception: the no-show standing (owner decision, P53). Each no-show that
  still counts at a club is kept against a keyed fingerprint of the address
  (`no_show_carry`, no name, no address) until it stops counting, 90 days from
  its booking; a new account with the same address takes it over at its first
  sign-in, so a club's block holds. Tags and history do not carry over. The
  completion sweep drops each row as it lapses. **Rotating
  `DATA_ENCRYPTION_KEY` ends every carry-over**: the fingerprint is keyed from
  it, and an old fingerprint never matches a new one.

**It refuses**, and changes nothing, when:

| Refusal                           | What to do                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| upcoming bookings (it lists them) | Ask the person to cancel the ones they made and leave the ones they were added to. One past its club's cancellation cutoff is played first, or the club cancels it. Then run it again.                                                                                                                                                                                                                                                                         |
| a club account                    | The script refuses every account whose kind is CLUB, whatever roles it holds, and any other account that holds an OWNER, MANAGER or STAFF role at a club. Retiring a club (hiding it and its venues, cancelling its upcoming bookings with notice, keeping its financial records) is #459 and is not built, and there is no way around it by hand. Tell the person the request is recorded and will be carried out with #459, and keep the request until then. |
| no account has the address        | Nothing to do, or it was deleted already: a tombstone does not keep its address.                                                                                                                                                                                                                                                                                                                                                                               |

**A landing-page enquiry** (`contact_request`) belongs to no account, so the
script does not touch it. If the person asks for theirs to be erased too:

```sql
DELETE FROM contact_request WHERE lower(email) = 'maria@example.bg';
```

**A notice of illegal content** (`illegal_content_notice`, #715) belongs to no
account either. The retention sweep clears the sender's name and email 6 months
after the decision on its own. If the sender asks for theirs to be erased
sooner, clear them and keep the notice, which is a moderation record (a notice
still in the queue then gets no decision email):

```sql
UPDATE illegal_content_notice
   SET "notifierName" = NULL, "notifierEmail" = NULL, "contactErasedAt" = now()
 WHERE lower("notifierEmail") = 'maria@example.bg';
```

## Copying the profile pictures (#458)

Since #458, sign-in keeps its own copy of a Google or Facebook profile picture
in the media bucket (`avatars/{userId}/…`, docs/media-storage.md) and pages
show that copy. Accounts that signed in before the deploy still hold the
provider's URL. Pages no longer show it: the initials stand in, so no viewer's
IP address reaches Google or Meta. Their next sign-in copies the picture. To
copy everyone's at once, run this **once, after the deploy**.

Without `--confirm` it is a dry run: it counts the accounts holding a
provider's URL, by provider, and fetches and writes nothing. With
`--confirm` it copies them one at a time:

```bash
npm run backfill:avatars
npm run backfill:avatars -- --confirm
```

On the VM, in the migrator image as the other scripts. The env file supplies
`DIRECT_DATABASE_URL` and the media settings (`MEDIA_STORAGE`, `GCS_BUCKET`,
`GCS_CREDENTIALS_BASE64`):

```bash
sudo docker run --rm --network playerz_internal --env-file /opt/playerz/.env -w /app \
  playerz-migrator:local npx tsx scripts/backfill-avatars.ts

sudo docker run --rm --network playerz_internal --env-file /opt/playerz/.env -w /app \
  playerz-migrator:local npx tsx scripts/backfill-avatars.ts --confirm
```

It writes each copy's key only over the URL it read, so an account that signs
in meanwhile keeps what that sign-in saved. A picture that cannot be copied is
cleared instead: Facebook's URLs expire within weeks, so expect some
`not copied, STATUS` lines. The initials show for those, and the person's next
sign-in copies a fresh picture. Afterwards no stored picture points at Google
or Meta. It is safe to run again: copies already made are not read.

## Suspending a club

/platform/clubs (#254), with `TENANT_SUSPEND` and a step-up from the last 15
minutes. Each change states its own reason, which is audited twice: the
platform row (`PLATFORM_CLUB_SUSPENDED`, `PLATFORM_CLUB_CLOSED` or
`PLATFORM_CLUB_REOPENED`) and the club's own (`CLUB_STATUS_CHANGED`).

| Change  | What happens                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Suspend | Players stop seeing the club (`publicVenueFilter`) and can't book (`resolvePlayerTenant`). Every upcoming booking (PENDING or CONFIRMED, not yet started) is cancelled as the club, and each player gets the usual "the club cancelled" bell and email. Weekly series are cut at today. The staff keep **read-only** access: their Server Actions and v1 writes answer `CLUB_NOT_ACTIVE`, and the admin shows a banner. |
| Close   | The same, for good. A closed club can't be reopened.                                                                                                                                                                                                                                                                                                                                                                    |
| Reopen  | From SUSPENDED only. The club is visible and bookable again. The bookings the suspension cancelled **stay cancelled**.                                                                                                                                                                                                                                                                                                  |

The status commits first, then the bookings are cancelled one at a time, at
most 2000 per change. The answer reports `cancelled`, `failed` (each logged
with its booking id, component `club-status`) and `remaining`. A club past the
cap stays hidden and unbookable; cancel the rest with
`cancelUpcomingBookings` (src/app-layer/usecases/club-status.ts) from a
one-off script.

Deleting a club account on request (#459) builds on this: close the club,
then delete the holder's account.

## Deleting a club account on request

A club account can't delete itself (owner decision 3, #370): the club asks
through the contact form, and the platform retires it (#459).

```sh
npm run retire:club -- --email owner@club.bg
npm run retire:club -- --email owner@club.bg --confirm <club id> --reason "asked by email 2026-10-20"
```

The first is a dry run: the account, its club, how many upcoming bookings
would be cancelled, and how many other staff it has. The second, with the club
id the dry run printed and a reason (audited), does three things in order:

1. closes the club (`CLUB_STATUS_CHANGED`, actor SYSTEM, source operator):
   hidden and unbookable for good;
2. cancels its upcoming bookings as the club, each player told, and cuts its
   weekly series;
3. deletes the holder's account with `deleteAccount`, as `delete:account`
   would.

Kept: the club's bookings, fee lines, payments, credit ledger, audit log and
statements. Other staff keep their own accounts; their role at a closed club
no longer stops them deleting theirs.

If the holder also has upcoming bookings of their own as a player, step 3
stops after the club is closed; they cancel or leave them, then
`npm run delete:account` finishes.
