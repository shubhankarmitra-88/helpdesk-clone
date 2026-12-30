# Implementation Plan — Helpdesk Clone

Date: 2026-12-24 · Source: `docs/product/PRD.md`, `docs/engineering/TECH_DESIGN.md`. Paths are relative to the repo root.

## Progress

| Step | Status | Notes |
|---|---|---|
| PR 0 baseline, Vitest, CI | Done | Vitest approved (replaced the planned `node:test`) |
| A1 env validation | Done | zod; later extended with auth variables |
| A2 Prisma + Postgres | Done | Prisma 7.10.1 + `pg` adapter; `User`, `Group` |
| A3 logging, request ID, errors | Done | `pino`, `handle()`, `AppError`, `/api/health` |
| A4 seed and demo users | Done | `tsx`; 4 groups, 13 users on `@helpdesk.test` |
| B1 Google sign-in, B2 demo login | Done (review/merge pending) | Built together. Auth.js v5 beta pinned. Also added: auth guards, static shell |
| B3 `can()` policy | Done (in review) | `policy.ts` + status groups. 20 mutation checks, ESLint rule against role checks elsewhere. Decisions in TECH_DESIGN §4 |
| B4 route guard helper | Done (in review) | `handleAuthed()` + `GET /api/me`; `guard-scan.ts` audits pages, routes and server actions; tests written first |
| C1 catalog | Done (in review) | `Category`/`SubCategory` tables, JSON field schemas, seed (production-safe, adds only), `GET /api/catalog`. Tests first. Decisions: `needsApproval` for Hardware/Software/Access only; "Other" goes to HR; stable `key` slugs |
| C2 field validator | Done (in review) | `validateExtra()` in `src/server/catalog/validate.ts`: required, length (characters), select values, unknown keys, control characters (NUL), no coercion, all errors at once. Tests first, 30/31 mutations caught (1 equivalent) |
| C3 ticket tables | Done (in review) | `Ticket` and `AuditEvent` (migration `add_tickets`): database-made codes `TN-000001` (sequence + function, safe past 999,999), CHECK limits, `version` lock, RESTRICT links, immutable audit log (trigger). Tests first; 35 integration tests, 40 mutation checks on the schema |
| C4 workflow state machine | Done (in review) | `planTransition()` (pure) and `applyTransition()` (one transaction, version check) in `src/server/workflow/`. 10 events. Added to the policy: `ticket:close`, `isAssignable`. Added to the database: `AuditEvent.seq` (history order no longer depends on clocks). A scanner test fails when other code updates or deletes tickets. Tests first; 42 mutations caught |
| C5 ticket routes | Done (in review) | `POST /api/tickets`, `GET /api/tickets` (my requests, filters, cursor), `GET /api/tickets/:code`. Approver = manager, else the group lead (decided with the product owner). Idempotency-Key (new column + unique per requester). 64 KB JSON bodies. Policy now accepts a LEAD as approver. Tests first; about 150 mutation checks |
| D1 approval routes | Done (in review) | `POST /api/tickets/:code/{approve,reject,request-changes}` and `GET /api/approvals` (the inbox: waiting longest first, filters, cursor). Decisions run through `applyTransition()`; the service only checks input. Optional bodies (`readOptionalJsonObject`), `expectedVersion` for stale pages. Delegates are supported by the policy and the service, but nothing fills the delegate list yet (no availability table until E-steps). The inbox **page** moves to after C8 (the decision buttons live on the ticket page). Tests first; about 90 mutation checks |
| C6 home page | Done | `/`: greeting, three cards, filter bar (status, category, priority, **search**), rows, pages ("Showing 21–40 of 57", Prev, Next). The web address is the state; Prev works through a `trail` of cursors. The list API got `q` (title or ticket number) and `total`; the summary got the group, approver and assignee names. New: `loadHome()`, `getTicketStats()`, `ilike()` (and a lint rule that bans a raw `contains`: Prisma does not escape `%` and `_`). No assistant box (comes with F). Checked in a real Chrome (28 checks). The app shell is not responsive (fixed sidebar): not part of C6. Tests first; about 250 mutation checks |
| C7 new request form | Done | `/tickets/new`: seven category tiles, sub-category, title, description, priority, the fields of the category (drawn from the catalog), inline errors from the API, one POST per submit (the same Idempotency-Key on a retry). After submit, the home page shows the new ticket number. The browser warns before a reload or close once something is typed; moving inside the app keeps the draft. No AI box (F steps) and no attachments yet. Checked in a real Chrome (24 checks) |
| C8 ticket page | Done | `/tickets/:code`, read only: header, progress steps, details, description, extra fields with labels, history (times in India time). A ticket you may not see looks the same as a missing one (the page streams, so the HTTP status is 200). Edit and withdraw come with C9. Comments and attachments are not built. Checked in a real Chrome (19 checks) |
| D1 inbox page | Done | `/approvals` (oldest first, Next and First page) and the decision panel on the ticket page: Approve, Request changes, Reject (the last two ask for a reason). It sends `expectedVersion`; a change by another person shows a message and reloads. The side bar shows "Approvals" to approvers only. Checked in a real Chrome (16 checks) |
| C9 edit and withdraw | Done | `PATCH /api/tickets/:code` (title, description, extra fields; Waiting for approval, Pending Assignment, Needs changes) and `POST /api/tickets/:code/withdraw`. Both go through `applyTransition()` (new `edit` event). In Needs changes, saving also sends the request back. The history records changes (long texts as lengths). The page asks before a withdraw. Checked in a real Chrome (14 checks) |
| D2 routing rules | Done | No separate step: built in C1 (category group and approval), C5 (create) and D1 (approve). Changing the rules comes with G1 |
| D3 resolver queue | Done | `/queue` and `GET /api/queue` (open requests of my group, oldest first). `POST /api/tickets/:code/assign` (pick up, or a lead gives it to someone) and `.../status` (start, resolve, close). Buttons on the ticket page; the requester confirms a resolved request. All changes go through `applyTransition()`. Checked in a real Chrome (16 checks) |
| D4 comments | Done | New `Comment` table (migration `add_comments`). `GET/POST /api/tickets/:code/comments`, `PATCH/DELETE .../comments/:id` (author, 5 minutes, soft delete). Internal notes are left out in the database query for people who may not read them. Comments are not in the history, so it cannot reveal an internal note. No @mentions and no attachments yet. Checked in a real Chrome (12 checks) |
| E1 attachments | Done | Local disk behind `src/shared/server/storage.ts` (`STORAGE_DIR`), new `Attachment` table (migration `add_attachments`). Upload, download, remove own, on the ticket page. Upload goes through the app (no presign) and skips `proxy.ts`, which cuts bodies at 10 MB. Not built: virus scan and `scan_status`, files on comments, files on the new request form |
| E2 notifications | Done | Bell in the side bar, `Notification` table that is also the email outbox, sender for Maileroo (no SDK), `npm run worker`. Written in the same transaction as the change. Not built: a setting for which events send email, an alert for given-up emails |
| E3 approve from email | Done (in review) | `ApprovalLink` table (hashed random token), `/a/[token]` page and `POST /api/email-approval`, both public. Approve only, without sign-in (the product owner's choice), once, 72 hours. Opening the link changes nothing. History says it came from the email |
| E4 onward | Not started | |

Extra shift-left checks added along the way (see `docs/engineering/shift-left.md`): `check:lock`, `smoke`, `check:shell`, an ESLint rule for test hooks, and `guards.test.ts`.

**Rules for every step**
- One PR per step. Each PR builds, passes lint and tests, and can be merged alone.
- Schema changes are additive. Features sit behind flags when they touch users.
- Risk: **low** = no data or auth impact · **medium** = data or user-visible flow · **high** = auth, permissions, money-like or irreversible data, AI writes.

---

## Smallest first PR (recommended)

### PR 0 — Baseline, test runner, CI
| | |
|---|---|
| **Why** | The repo had no tests or CI. They must exist before logic. This PR changes no behavior. |
| **Files** | `package.json` (scripts: `test`, `typecheck`; dev deps `vitest`, `@vitest/coverage-v8`) · `vitest.config.ts` (new) · `src/lib/utils.test.ts` (new, tests `cn`) · `src/components/ui/badge.test.tsx` (new, optional, needs `@testing-library/react` + `jsdom`) · `.github/workflows/ci.yml` (new: install, lint, typecheck, test, build) · `.env.example` (new, empty keys list) · `.gitignore` (check `.env*`, `.next`) · `README.md` (run commands) |
| **Tests** | `cn` merges classes and resolves Tailwind conflicts. Badge renders the tone class. CI itself is the test: it must go green. |
| **Risk** | **Low** |
| **Size** | ~8 files, no app code change |

Commit the current shell (tokens, layout, sidebar, `/design`) as the first commit **before** this PR, so the diff is only tooling.

---

## Phase A — Foundation

| # | Step | Files to change | Why | Tests | Risk |
|---|---|---|---|---|---|
| A1 | Env + config validation | `src/server/env.ts` (Zod parse of env), `.env.example` | Fail fast on missing secrets; one place for config | Missing var throws; valid env parses | Low |
| A2 | Prisma + Postgres (local Docker) | `prisma/schema.prisma` (User, Group), `docker-compose.yml`, `src/server/db.ts`, `package.json` | Database base; no business tables yet | Migration applies on empty DB; `db` singleton connects (integration, testcontainers) | Low |
| A3 | Logging + request ID + error shape | `src/server/log.ts` (pino), `src/server/errors.ts` (`AppError`, codes), `src/server/http.ts` (`handle()` wrapper → `{error:{code,message}}`), `src/app/api/health/route.ts` | Same error format and logs everywhere; health check for deploy | Wrapper maps `AppError` to status; unknown error → 500 without stack; health returns 200 | Low |
| A4 | Seed + demo mode data | `prisma/seed.ts`, `package.json` (`db:seed`) | Fake users and groups so features can be tested without Google | Seed is idempotent (run twice, same counts) | Low |

## Phase B — Auth and permissions

| # | Step | Files to change | Why | Tests | Risk |
|---|---|---|---|---|---|
| B1 | Auth.js with Google + domain check | `src/auth.ts`, `src/app/api/auth/[...nextauth]/route.ts`, `src/app/login/page.tsx`, `src/middleware.ts` (use `proxy` file name if Next 16 requires it) | Sign-in is required for every other step | Wrong domain rejected; unauthenticated → login; session has `userId` and roles (unit with mocked profile) | **High** (auth) |
| B2 | Demo-login provider (dev only) | `src/auth.ts`, `src/app/login/page.tsx` | Test and demo without real Google; **must be off in production** | Provider absent when `NODE_ENV=production` or flag off | **High** (auth bypass if misconfigured) |
| B3 | Policy function `can()` | `src/server/auth/policy.ts`, `src/server/auth/policy.test.ts` | One place for all permission rules (TECH_DESIGN §4) | Table test: every action × role × state; self-approval blocked; hidden ticket → not visible | **High** |
| B4 | Current-user helper + role guard for routes/actions | `src/server/auth/current-user.ts`, `src/server/http.ts` | Routes get the user without repeating code | Unauthenticated → 401; inactive user → 401 | Medium |

## Phase C — Catalog and tickets (requester flow)

| # | Step | Files to change | Why | Tests | Risk |
|---|---|---|---|---|---|
| C1 | Catalog tables + seed (7 categories, sub-categories, field schemas) | `prisma/schema.prisma` (Category, SubCategory), `prisma/seed.ts`, `src/server/catalog/service.ts`, `src/app/api/catalog/route.ts` | Forms and rules are data (PRD §3.6) | Seed matches PRD table; `GET /api/catalog` returns schemas; inactive hidden | Low |
| C2 | Field-schema validator | `src/server/catalog/validate.ts`, `.test.ts` | Validate `extra` JSON per category on write | Required fields; max lengths (120, 9900); enum values; unknown keys rejected | Medium |
| C3 | Ticket tables + code sequence | `prisma/schema.prisma` (Ticket, AuditEvent), `prisma/migrations/*` (sequence for `TN-000001`) | Core data | Codes are unique and increasing under 20 parallel inserts | **Medium** (migration, hard to change later) |
| C4 | Workflow state machine | `src/server/workflow/transitions.ts`, `.test.ts` | Only place that changes status | Matrix: every status × event × role; invalid → `INVALID_STATE`; version conflict → 409 | **High** (core logic) |
| C5 | Create/list/get ticket service + API | `src/server/tickets/service.ts`, `src/app/api/tickets/route.ts`, `src/app/api/tickets/[code]/route.ts` | Requester can raise and read tickets | Create sets approver snapshot and group; idempotency key replays; list filters + cursor; other user's ticket → 404; audit row written in same transaction | Medium |
| C6 | Home page (list, stats, filters, pagination, search) | `src/app/(app)/page.tsx`, `src/components/tickets/{home-view,ticket-row,stat-card,filter-bar,filter-form,pagination,empty-state,category-icon}.tsx`, `src/lib/{home-params,ticket-labels}.ts`, `src/server/tickets/{home,stats,like}.ts` (no `api-client.ts`: the page calls the services on the server) | Match `docs/reference/01-home.jpg` | Component tests; filter changes query; empty state; visual snapshot vs reference | Low |
| C7 | New request form (manual path, 7 categories) | `src/app/(app)/tickets/new/page.tsx`, `src/components/tickets/{new-request-form,new-request-fields,category-tiles,dynamic-fields,priority-pills,form-field}.tsx`, `src/lib/new-request.ts` | Match `docs/reference/03-new-request.jpg`; fields come from catalog | Each category renders the right fields; required errors inline; "leave page" warning only after typing; submit calls API once | Medium |
| C8 | Ticket detail page (read-only) | `src/app/(app)/tickets/[code]/{page,not-found}.tsx`, `src/components/tickets/{ticket-detail-view,stepper,meta-grid,timeline}.tsx`, `src/lib/ticket-view.ts`, `src/server/tickets/detail.ts` | Match `docs/reference/02-ticket-detail.jpg` | Stepper step by status; timeline shows diffs; 404 for hidden ticket; visual snapshot | Low |
| C9 | Edit + withdraw | `src/app/api/tickets/[code]/route.ts` (PATCH), `.../withdraw/route.ts`, `src/components/tickets/edit-dialog.tsx` | PRD §3.8 rules | Edit allowed only in 3 states; category/priority not editable; audit diff `375 → 440 chars`; withdraw blocked after Resolved | Medium |

## Phase D — Approval and resolver flows

| # | Step | Files to change | Why | Tests | Risk |
|---|---|---|---|---|---|
| D1 | Approve / reject / request changes | `src/server/approvals/{service,input,dto,route-handler}.ts`, `src/app/api/approvals/route.ts`, `src/app/api/tickets/[code]/{approve,reject,request-changes}/route.ts` (API done). The page `src/app/(app)/approvals/page.tsx` came after C8 | Approver inbox (new, not in original) | Only the snapshotted approver or delegate; requester cannot self-approve; reason required for reject; auto-route to group after approve | **High** |
| D2 | Routing rules | `src/server/routing/service.ts`, Category `needs_approval`, `group_id` | No-approval categories skip to Pending Assignment | Approval vs non-approval category paths | Medium |
| D3 | Resolver queue, assign, status change | `src/server/queue/service.ts`, `src/app/api/queue/route.ts`, `src/app/api/tickets/[code]/{assign,status}/route.ts`, `src/app/(app)/queue/page.tsx` | Resolvers can work tickets | Only group members; lead can reassign; status path valid; edit locks once "Assigned" | **High** |
| D4 | Comments (public/internal) | `prisma/schema.prisma` (Comment), `src/server/comments/service.ts`, `src/app/api/tickets/[code]/comments/route.ts`, `src/components/tickets/comment-box.tsx` | Core communication | Internal hidden from requester at API and UI; 5000 char limit; XSS escaped; edit/delete window 5 min | **High** (data leak risk) |

## Phase E — Files, notifications, nudge

| # | Step | Files to change | Why | Tests | Risk |
|---|---|---|---|---|---|
| E1 | Attachments (presign/confirm, scan status) | `prisma/schema.prisma` (Attachment), `src/server/attachments/{service,storage}.ts`, API routes, `src/components/tickets/dropzone.tsx` | Upload up to 10 files, 25 MB | Limits; blocked types (.exe/.dll default off); signed URL expiry; scan fail → blocked; fake storage adapter | **High** (file handling) |
| E2 | Notifications + outbox + worker | `prisma/schema.prisma` (Notification, Outbox), `src/server/notifications/*`, `src/worker/index.ts`, `src/app/api/notifications/route.ts`, `src/components/bell.tsx` | Bell and email; no lost messages | Outbox retries with backoff; idempotent send; bell unread count; relative time labels | Medium |
| E3 | Approver email actions (signed tokens) | `src/server/approvals/tokens.ts`, `src/app/a/[token]/page.tsx` | One-click approve from email | Token single-use, expires 72 h, bound to ticket+action; replay → 410 | **High** |
| E4 | Nudge + escalate | `prisma/schema.prisma` (Nudge, StepPolicy, UserAvailability), `src/server/nudges/{eligibility,service}.ts`, API routes, `src/components/tickets/nudge-button.tsx` | PRD §12.6 | Eligibility: before wait time, repeat interval, max 3, leave → delegate, quiet hours, Critical bypass; escalate needs reason; status never changes | Medium |

## Phase F — AI assistant

| # | Step | Files to change | Why | Tests | Risk |
|---|---|---|---|---|---|
| F1 | Draft with AI (no write) | `src/server/assistant/draft.ts`, `src/app/api/assistant/draft/route.ts`, hero card + form prefill | Biggest user-visible gain | Mock Claude: valid draft matches catalog; invalid category rejected; timeout falls back to manual form with text kept; rate limit per user | Medium |
| F2 | Assistant chat (read tools) | `src/server/assistant/{tools,chat}.ts`, `src/app/api/assistant/chat/route.ts`, `src/components/chat/*` | Status lookup using the same service as the home page | "My open tickets" equals home list (regression for original bug); internal comments never returned; out-of-scope refused | **High** |
| F3 | Assistant write tool (`add_comment` with confirm) | `src/server/assistant/tools.ts`, confirm UI | Allows commenting by chat | No write without confirm token; acts as signed-in user only; audit shows "via assistant" | **High** |

## Phase G — Admin, hardening, release

| # | Step | Files to change | Why | Tests | Risk |
|---|---|---|---|---|---|
| G1 | Admin console (users, groups, categories, fields, rules, step policies) | `src/app/(app)/admin/*`, `src/app/api/admin/*` | New category without deploy | Non-admin → 403; schema change keeps old tickets readable; audit of admin changes | **High** |
| G2 | Observability | `src/server/telemetry.ts`, Sentry init, metrics, alerts doc | TECH_DESIGN §6 | Logs contain no ticket text (test with sample); error includes request ID | Low |
| G3 | E2E + visual suite | `e2e/*.spec.ts`, `playwright.config.ts` | Release gate | 7 categories happy path; approver; resolver; nudge → escalate; visual diffs ≤ 2% | Low |
| G4 | Feature flags + rollout config | `src/server/flags.ts`, env | `ai_draft`, `ai_chat`, `nudges`, `email_actions` | Flag off → route returns 404 and UI hides control | Low |
| G5 | Deploy (staging → pilot) | `Dockerfile` or Vercel config, `.github/workflows/deploy.yml`, runbook `docs/runbook.md` | TECH_DESIGN §8 | Smoke test after deploy; rollback rehearsal | Medium |

---

## Order and dependencies
```
PR0 → A1 → A2 → A3 → A4 → B1 → B3 → B4 → (B2) → C1 → C2 → C3 → C4 → C5 → C6/C7/C8 → C9
   → D1 → D2 → D3 → D4 → E1 → E2 → E3 → E4 → F1 → F2 → F3 → G1 → G2 → G3 → G4 → G5
```
UI steps C6, C7, C8 can run in parallel after C5. G2 (logging basics) can move earlier if wanted.

## Tradeoffs in this plan
- **Vertical slices vs layers:** each step delivers a testable slice. Cost: some rework when the next slice needs a column. Accept; migrations are additive.
- **Auth before features (B before C):** slower first demo, safer. Alternative: demo-login first for speed. Chosen order keeps `can()` from being added late.
- **AI last (F):** the app is useful without it, and the manual form is the fallback. Cost: the headline feature arrives late. Option: do F1 right after C7 behind a flag.
- **Admin console late (G1):** categories are seeded until then, so an admin must use SQL or seed to change them.

## Open items that can block steps
- Manager data source (blocks C5 approver snapshot, D1).
- Hosting and storage choice (blocks E1, G5).
- Chat tool choice (not in this plan; Phase 3).
- Claude API policy approval (blocks F1).
