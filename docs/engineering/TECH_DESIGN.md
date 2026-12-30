# Technical Design — Helpdesk Clone (lightweight)

Date: 2026-12-24 · Scope: `docs/product/PRD.md` Phase 1 (+ Nudge §12.6). Status: living design. Progress is tracked in `IMPLEMENTATION_PLAN.md`.

## 0. Architecture (one view)
- **One Next.js app** (App Router, TypeScript). UI + route handlers + server actions.
- **Postgres** (Prisma). **S3-compatible** storage for files. **Claude API** for AI.
- **Background worker** (same codebase, separate process or cron endpoint) for SLA, nudge windows, emails, virus scan.
- **Modules** (folders in `src/features/`, see `STRUCTURE.md`; `auth` is in `src/shared/`): `auth`, `tickets`, `workflow`, `approvals`, `comments`, `attachments`, `nudges`, `notifications`, `assistant`, `admin`, `audit`.

**Tradeoff:** modular monolith vs microservices. Monolith is faster to build and deploy. Cost: one failure domain. Accept for an internal tool; keep module boundaries clean so a split is possible later.

---

## 1. API changes
All routes are new (greenfield). REST-style route handlers under `/api`, JSON, Zod validation. Server actions are used only for form posts from the UI that call the same service functions.

| Area | Endpoint | Notes |
|---|---|---|
| Auth | `GET/POST /api/auth/*` | Auth.js, Google, `hd` domain check |
| Tickets | `GET /api/tickets` | my requests, newest first. Filters: `status`, `category`, `priority`; `q` (part of the title or of the ticket number, 1-100 characters, one line); `limit` 1-50 (default 20); opaque `cursor`. Unknown, repeated or bad parameters are refused (400). The answer has `total` (all matching requests). Each line also has the names of the group, approver and assignee. Search text is passed as a value and its `%` and `_` are escaped by `ilike()` |
| | `POST /api/tickets` | creates ticket; optional `Idempotency-Key` header (a repeat returns the same ticket: 200 + `Idempotent-Replay: true`; different content with the same key: 409 `IDEMPOTENCY_CONFLICT`). JSON only, at most 64 KB (415 / 413) |
| | `GET /api/tickets/:code` | |
| | `PATCH /api/tickets/:code` | edit title, description, extra fields (state-gated) |
| | `POST /api/tickets/:code/withdraw` | |
| | `POST /api/tickets/:code/priority` | requester (with note) or resolver |
| | `POST /api/tickets/:code/reopen` | Phase 2 |
| Approvals | `GET /api/approvals` | my inbox (built in D1): requests waiting for my approval, longest first. Filters `category`, `priority`; `limit` 1-50; opaque `cursor`; no `status` filter. 403 for people who cannot approve |
| | `POST /api/tickets/:code/approve` · `/reject` · `/request-changes` | built in D1. Body optional for approve; `{ reason }` required for the other two; optional `expectedVersion`. Answers `{ ticket }`. Order of errors: 404 (cannot see it), 403 (may not do it), 409 (wrong state or stale version), 400 (bad input) |
| Resolver | `GET /api/queue` | by group, unassigned, mine |
| | `POST /api/tickets/:code/assign` · `/status` | |
| Comments | `GET/POST /api/tickets/:code/comments` | `visibility: public \| internal` |
| Files | `POST /api/tickets/:code/attachments/presign` → client uploads → `POST .../attachments/confirm` | direct-to-storage upload |
| Nudge | `GET /api/tickets/:code/nudge` | returns `{canNudge, availableAt, remaining, target}` |
| | `POST /api/tickets/:code/nudge` · `/escalate` | |
| Notifications | `GET /api/notifications` · `POST /api/notifications/read` | |
| Assistant | `POST /api/assistant/draft` | free text → draft (no write) |
| | `POST /api/assistant/chat` | streaming; tools below |
| Catalog | `GET /api/catalog` | categories, sub-categories, field schemas |
| Admin | `/api/admin/{users,groups,categories,fields,rules,step-policies}` | CRUD |

**Rules for the API:**
- Cursor pagination, not offset (stable for growing lists).
- Errors use one shape: `{error:{code,message,fields?}}`.
- Ticket code `TN-000028` is the public ID; the internal ID is never exposed.

**Tradeoff:** REST vs tRPC/GraphQL. REST is simple, testable with curl, and works with email-link actions (approve buttons). Cost: manual types. Mitigate by sharing Zod schemas.

---

## 2. Service changes
| Service | Responsibility | Key decision |
|---|---|---|
| `workflow` | State machine: allowed transitions, who may do them, side effects | `planTransition()` decides (pure, no database); `applyTransition()` runs the plan in one transaction: ticket update with a version check, then the history lines. No status is set anywhere else (`src/features/tickets/server/workflow/guards.test.ts` fails otherwise). |
| `tickets` | Create/edit/list; validate extra fields against admin-defined schema | Field schema is data (JSON schema), so new categories need no deploy. |
| `routing` | Category → approval rule + resolver group | Rules read from DB, cached 60 s. |
| `approvals` | Approver lookup (manager), delegate, decision | Approver is **snapshotted** on the ticket at creation. |
| `nudges` | Eligibility (wait time, interval, max), escalate, delegate on leave, quiet hours | Eligibility is computed server-side only. UI never decides. |
| `notifications` | Fan-out: in-app, email, chat | Writes an outbox row; worker sends. |
| `assistant` | Claude tool-use loop | Tools: `list_my_tickets`, `get_ticket`, `draft_ticket`, `add_comment` (needs confirm). Tools call the **same service functions** as the UI. This fixes the original "no open tickets" bug. |
| `attachments` | Presign, confirm, scan, serve via signed URL | Block `.exe`/`.dll` by default. |
| `audit` | Append-only events with field diffs | Written in the same DB transaction as the change. |
| `worker` | Outbox sender, SLA/nudge-window ticker, virus-scan result handler | Idempotent jobs. |

**Tradeoffs:**
- **Outbox pattern** for notifications: no lost messages, small delay (seconds). Alternative (send inline) is simpler but loses messages on failure.
- **Server computes nudge eligibility:** one extra call per ticket page. Safer than client clocks.
- **Assistant uses service layer, not DB queries:** one source of truth for permissions.

---

## 3. Data changes
New schema (PostgreSQL, Prisma). Main tables only; see PRD §8 for fields.

```
User(id, email*, name, role, manager_id→User, group_id?, active)
Group(id, name, lead_id→User)
UserAvailability(user_id, delegate_id, from, to)
Category(id, key*, name*, icon, position, group_id→Group (RESTRICT), needs_approval, field_schema jsonb, active)
SubCategory(id, category_id→Category (RESTRICT), key, name, position, active; unique(category_id,key), unique(category_id,name))
Ticket(id, code*, title, description, priority, status, category_id, sub_category_id?,
       requester_id, approver_id?, assignee_id?, group_id, extra jsonb,
       step_entered_at, routed_at?, version int, created_at, updated_at, resolved_at?)
Comment(id, ticket_id, author_id, body, visibility, edited_at, deleted_at)
Attachment(id, ticket_id, comment_id?, key, name, size, mime, scan_status)
AuditEvent(id, seq, ticket_id, actor_id?, type, from_status?, to_status?, diff jsonb?, created_at)   -- immutable: a trigger rejects UPDATE and DELETE
Nudge(id, ticket_id, step, from_user_id, to_user_id, message, channel, seq, escalated, created_at)
StepPolicy(id, step, priority, nudge_after_min, repeat_every_min, max_nudges, escalate_to)
Notification(id, user_id, ticket_id, type, payload, read_at)
Outbox(id, channel, to, payload, attempts, next_try_at, sent_at, error)
ChatSession(id, user_id) / ChatMessage(id, session_id, role, content, tool_calls jsonb)
```

**Decisions:**
- `Ticket.code` is made by the database (`next_ticket_code()` on a sequence): `TN-000001`, and the plain number from one million on (Postgres `lpad` would cut a longer number). Unique, never reused; a rolled-back insert leaves a gap.
- **Built in C3:** enums `TicketStatus` (same 10 values as `workflow/status.ts`), `Priority`, `AuditEventType` (same values as `workflow/audit.ts`); tests compare the lists with the database. `routedAt` is set once when the ticket reaches its group (the policy reads it). `approverId` and `groupId` are snapshots taken at creation.
- **Rules the database enforces itself:** code format, title 1 to 200 and description 1 to 9900 characters (not only spaces), `version >= 1`, every link RESTRICT (nothing is hard-deleted), and the audit log is immutable (a row trigger raises on UPDATE and DELETE). TRUNCATE is not blocked, so tests can start clean (`resetDb`). A database owner can still drop the trigger: it guards against bugs and accidents, not a malicious DBA.
- `Ticket.version` = optimistic lock. Concurrent edit or approve returns 409.
- `Ticket.step_entered_at` drives wait-time display and nudge eligibility.
- `extra` is JSONB validated by `Category.field_schema` through `validateExtra()` (`src/features/catalog/server/validate.ts`). It rejects unknown keys, control characters (Postgres cannot store NUL) and type mismatches, never coerces, and reports all problems at once under `extra.<key>`. Tradeoff: flexible, but no SQL-level constraints. Accept; validate in service.
- Soft delete only (`deleted_at`). No hard delete of tickets, comments or audit.
- Indexes: `(requester_id, created_at)`, `(group_id, status)`, `(approver_id, status)`, `(assignee_id, status)`, GIN on `to_tsvector(title||description)` for search.
- **Migration:** all new tables. Seed: groups, 7 categories with sub-categories and field schemas from PRD §3.6, step policies, demo users.
- **Data retention:** chat sessions 90 days; audit forever.

---

## 4. Permission rules
Roles: `requester` (everyone), `approver` (anyone who is a manager), `resolver` (member of a group), `lead` (group lead), `admin`. A user can hold several.

| Action | Allowed when |
|---|---|
| View ticket | requester, approver (or their delegate), watchers, staff of the ticket's group **once the ticket is routed to the group**, admin |
| View **internal** comment | resolver of ticket's group, lead, admin only |
| Edit ticket | requester, and status ∈ {Waiting for approval, Pending Assignment, Needs changes} |
| Close (confirm solved) | requester, status = Resolved |
| Withdraw | requester, status not Resolved/Done |
| Approve / reject / request changes | the snapshotted approver or their active delegate; status = Waiting for approval; never the requester (self-approval blocked) |
| Assign (pick up) / change status | resolver or lead of the ticket's group, once routed |
| Reassign to someone else | lead of the ticket's group |
| Change priority | requester (note required) or resolver |
| Nudge | requester or watcher; only toward the current step holder; time/count rules pass |
| Escalate | requester after max nudges; reason required |
| Admin endpoints | admin only |
| Assistant tools | act only as the signed-in user; `add_comment` needs explicit confirm; never returns internal comments to a requester |

**Decisions made when building `src/shared/auth/policy.ts` (B3):** these go beyond the table above.
- **Approver (built in C5):** the requester's manager if that person is active and holds APPROVER or LEAD; otherwise the lead of the category's resolver group (the CREATED history line records `approverSource`: `manager` or `group_lead`); otherwise the request is refused with 409 `NO_APPROVER`. Nobody approves their own request. The policy accepts a LEAD as a chosen approver. The weak point: the same lead can approve and then work the ticket.
- **Decisions (built in D1):** the chosen approver, or a person who acts for them, can approve, reject or request changes. A decision is one `applyTransition()` call, so it is one transaction and one winner when two people act at once. The inbox shows the requests of the approvers who handed their approvals to the user, plus the user's own. The delegate list (`actingForApproverIds`) is not filled by any code yet; it comes with the availability step.
- Staff of a group see a ticket only after it is routed to the group (`routed`). A request that still waits for the manager's approval can be sensitive.
- Admin is read-only on tickets: view, and read internal comments. Admin cannot approve, edit, assign, reassign or comment. This keeps separation of duties.
- "Lead can reassign" is its own action, `ticket:reassign`. A resolver can pick a ticket up (`ticket:assign`); giving it to someone else needs a lead.
- A lead counts as group staff even without the RESOLVER role.
- The approver must still hold the APPROVER or the LEAD role. A delegate does not (the approver chose them).
- Public comments: requester, approver or delegate, watchers, group staff. Internal comments: group staff only (admin can read, not write).
- Inactive users, users with no matching role, unknown actions, and ticket actions without a ticket are all denied.
- The policy decides WHO. Whether a status change is valid (for example Pending Assignment to Done) belongs to the state machine (C4).

**Enforcement:**
- One `can(user, action, ticket)` function (and `assertCan`, which throws 404 or 403) in `src/shared/auth/policy.ts`. Every route and assistant tool calls it. An ESLint rule bans role checks everywhere else. A hand-written permission matrix test (every status x every action x 15 kinds of user) guards the rules.
- Return **404** (not 403) for tickets the user cannot see (no existence leak).
- Email-button actions (approve/reject) use signed, single-use, 72 h tokens bound to approver + ticket + action, and require sign-in to complete a reject.

**Tradeoff:** central policy function vs DB row-level security. Central function is easier to test and read. RLS is stronger against bugs. Start central; add RLS later if needed.

---

## 5. Error handling
| Case | Behavior |
|---|---|
| Validation | 400 with per-field errors; form shows them inline. |
| Not signed in / wrong domain | 401 → login page with a clear message. |
| Not allowed | 403 for known resources, 404 for hidden tickets. |
| Invalid transition (for example approve twice) | 409 `INVALID_STATE`; UI refreshes the ticket. |
| Concurrent edit | 409 `VERSION_CONFLICT`; UI shows "ticket changed, reload". |
| Nudge too early / limit | 429 `NUDGE_NOT_AVAILABLE` with `availableAt`. |
| Upload too large / bad type | 413 / 415 at presign; scan fail → file marked `blocked`, user told. |
| Duplicate submit | `Idempotency-Key` returns the original result. |
| AI failure or timeout (15 s) | "Draft with AI" falls back to the manual form with text kept. Chat shows retry. Never blocks ticket creation. |
| Email/chat send failure | Outbox retries with backoff (1, 5, 30 min; 5 tries), then marks failed and alerts admin. Ticket flow is never blocked. |
| DB down | 503 with a friendly page; health check fails; no partial writes (transactions). |
| Unhandled | 500 with a request ID shown to the user. No stack traces to the client. |

---

## 6. Observability
- **Logs:** structured JSON (pino). Fields: `requestId`, `userId`, `ticketCode`, `action`, `durationMs`. No ticket text, no tokens, no comment bodies in logs.
- **Metrics:** request rate/latency/error by route; ticket created/transition counts; outbox queue depth and age; nudge sent/blocked/escalated; AI latency, token use, error rate; upload scan time.
- **Tracing:** OpenTelemetry on routes, DB and Claude calls.
- **Errors:** Sentry (or equivalent) with release tags; PII scrubbing on.
- **Alerts:** 5xx rate > 2% for 5 min; outbox oldest item > 15 min; AI error rate > 20%; worker heartbeat missing 5 min; login failures spike.
- **Business dashboard (admin):** open tickets by status, time per step, SLA misses, nudges per step. Same data as §12.6 report.
- **Audit** is a product feature (AuditEvent), not only ops logs.

**Tradeoff:** hosted tools (Sentry, Grafana Cloud) are fast to set up but send metadata off-site. Check company policy; self-host if needed.

---

## 7. Test plan
| Layer | What | Tool |
|---|---|---|
| Unit | `workflow.transition` matrix (every status × event × role); `can()` policy table; nudge eligibility (time, interval, max, leave, quiet hours); field-schema validation | Vitest |
| Integration | Route handlers against a real Postgres (testcontainers): create → approve → assign → resolve; version conflict; idempotency; internal-comment hiding; attachment flow with fake storage | Vitest + testcontainers |
| AI | Tool-calling with a **mocked Claude**: tools call service layer; confirm required for writes; "my open tickets" equals home-page query (regression for original bug). Small live eval set (20 prompts) run manually before release | Vitest + eval script |
| E2E | Requester happy path for all 7 categories; approver via email link; resolver queue; nudge → escalate; edit lock after work starts | Playwright |
| Visual | Pages vs `docs/reference/` screenshots (desktop 1568×769, phone 390×844), 2% tolerance | Playwright snapshots |
| Security | Authz tests per endpoint (wrong user/role → 404/403); signed-token replay; upload type/size; XSS in comments; rate limits | Vitest + manual review |
| Load (light) | 200 users, list and ticket page p95 < 500 ms | k6 |
| Accessibility | axe on main pages; keyboard flow of form | Playwright + axe |

**Gates:** unit + integration + e2e smoke must pass in CI before merge. Coverage target: 90% on `workflow`, `policy`, `nudges`; no global target.

---

## 8. Rollout plan
| Step | What | Exit check |
|---|---|---|
| 0. Foundation | Staging env, CI, DB migrations, secrets, Sentry, seed data | Deploy from main works; health check green |
| 1. Internal alpha | Dev team only, demo mode (fake users) | E2E suite green on staging |
| 2. Pilot | One team (~20 users), one group of resolvers, real Google login. Old helpdesk stays the system of record | No P1 bugs for 1 week; resolver feedback done |
| 3. Wider rollout | Add teams by feature flag per group; enable nudges and AI drafting separately | Error rate < 1%; outbox age < 5 min |
| 4. General availability | All users; old tool read-only, then retired | Sign-off from IT head |

**Feature flags:** `ai_draft`, `ai_chat`, `nudges`, `email_actions`, `chat_integration`. Each can be turned off without deploy.
**Migrations:** forward-only, additive; deploy code that works with old and new schema (expand → migrate → contract).
**Rollback:** redeploy previous build (stateless app); DB changes are additive so no data rollback. Outbox pauses via flag.
**Data from old system:** import is a separate task (not in Phase 1). Ask whether old tickets must be migrated.
**Comms:** short guide and 15-minute demo to pilot users; feedback link in the sidebar.

**Tradeoff:** pilot first (slower, safer) vs big-bang (fast, risky). Pilot is chosen because resolvers' queue and approver flows were not visible in the original and are my design.

---

## 9. Open questions
1. Hosting: Vercel/managed cloud, or company network only? (Affects storage, AI egress, monitoring choices.)
2. Where is the manager relationship stored (Google Workspace directory, HR system)? Needed for the approver.
3. Must old tickets be imported?
4. Is Slack or Google Chat the company chat?
5. Data region and retention rules for tickets and AI chat logs?
6. Is sending ticket text to the Claude API allowed by company policy?

## 10. Top risks
| Risk | Mitigation |
|---|---|
| Resolver/approver/admin flows are guesses | Pilot with real resolvers; review screens before build |
| AI leaks internal data | Tools go through `can()`; never pass internal comments to requester sessions; log tool calls |
| Nudge becomes spam | Server limits, quiet hours, admin report |
| Field-schema flexibility hides bad data | Validate on write; migration tests per schema version |
| Manager data missing → ticket stuck | Fallback approver per group; admin alert for unrouted tickets |
