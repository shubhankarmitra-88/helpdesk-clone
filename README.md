# Helpdesk (clone)

Next.js app. Project docs are in [`docs/`](docs/README.md): product requirements, technical design, implementation plan. Working rules for AI assistants are in [`CLAUDE.md`](CLAUDE.md).

```bash
npm install
npm run dev        # http://localhost:3000  (token preview at /design)
npm run lint
npm run typecheck
npm test           # Vitest, Node 24+
npm run build
npm run check:shell # the built static shell of each page contains the app frame (run after build)
npm run smoke      # starts the built app and sends real requests (needs the database; run after build)
npm run e2e        # the main flow in Chrome (run after build; needs TEST_DATABASE_URL, a database ending in _test)
npm run check:lock # lockfile works with the newest npm (npm 11 can drop entries that npm 12 needs)
```

## Folders

Code is grouped by feature: `src/features/<name>/`, with common code in `src/shared/`. See `docs/engineering/STRUCTURE.md`.

## API conventions

- Public routes use `handle()` (`src/shared/server/http.ts`); every other route is exported through `handleAuthed()` (`src/shared/auth/route.ts`): 401 for anonymous or deactivated users, an optional global permission (`{ can: "admin:access" }`, else 403), and the user passed to your handler. Ticket permissions: load the ticket, then `assertCan(user, action, ticket)`. `guards.test.ts` fails for a route, page or server action that skips this.
- Both wrappers add an `x-request-id`, log one JSON line per request, and return errors as `{ "error": { "code", "message", "fields?", "requestId" } }`.
- Tickets: `POST /api/tickets` (raise a request; optional `Idempotency-Key`), `GET /api/tickets` (my requests: filters, `q` search, `limit`, `cursor`; the answer has `total`), `GET /api/tickets/:code`. Bodies are JSON, at most 64 KB. A request that needs approval goes to the requester's manager, or to the group lead when there is none; if nobody can approve, the answer is 409 `NO_APPROVER`.
- Home page `/`: my requests with three cards, filters (status, category, priority), a search box (title or ticket number) and pages. The web address is the state (`/?status=DONE&q=wifi`), so Back, Forward and bookmarks work.
- New request `/tickets/new`: choose a category, fill the form, submit. The fields of each category come from the catalog. Attachments and AI drafting are not built yet.
- Ticket page `/tickets/TN-000001`: progress, details and history of one request. Its requester can edit it (until work starts) or withdraw it. Times are India time.
- Files on a request: add up to 10 files of 25 MB (PDF, images, Office, text, CSV, ZIP; no programs). Everyone on the request can download them. They are stored in `STORAGE_DIR`. No virus scan yet.
- Notifications: the bell lists what needs you. The same is sent by email through Maileroo (`npm run worker`), except "new in your team queue".
- Before every push, a Git hook runs lint, type check and all tests (`npm install` turns it on; the database must be up).
- Approve from email: the approval email has an "Approve" link that needs no sign-in. It works once, for 72 hours, and only approves. Anyone who holds the email can use it.
- Comments on a request: everyone on it can read and write them. The resolver team can also write internal notes that the requester never sees. The author can edit or delete a comment for 5 minutes.
- Approvals `/approvals` (approvers only): the requests that wait for you. Open one to approve it, send it back or reject it. In the demo login, use `maya.manager@helpdesk.test`.
- Queue `/queue` (resolvers and leads): the open requests of your team. Open one to pick it up, start work or resolve it; a lead can give it to another person. In the demo login, use `ira.it@helpdesk.test` or `ivan.lead@helpdesk.test`.
- Approvals: `GET /api/approvals` (my inbox: requests waiting for my approval, longest first; filters `category`, `priority`, `limit`, `cursor`), `POST /api/tickets/:code/approve`, `/reject`, `/request-changes`. The body may be left out for approve; reject and request-changes need `{ "reason" }` (1-1000 characters). Optional `expectedVersion` refuses a stale page with 409 `VERSION_CONFLICT`. Only the chosen approver (or someone who acts for them) may decide: the requester gets 403, a stranger gets 404.
- Ticket extra fields are checked with `validateExtra(fields, input)` (`src/features/catalog/server/validate.ts`), which throws the shared 400 error with one message per field (`extra.<key>`).
- Throw `AppError(code, message)` from `src/shared/server/errors.ts` for expected failures. Unknown errors become a generic 500; details go to the log only.
- `GET /api/health` returns 200 when the database answers and 503 when it does not (use it as the deploy readiness check).
- Log level comes from `LOG_LEVEL`. Secrets (`password`, `token`, `authorization`, `cookie`) are redacted. Never log ticket text.

## Sign-in

Google sign-in through Auth.js v5. Only accounts on `ALLOWED_EMAIL_DOMAIN` (default `digit88.com`) are let in. The account must have a verified email and the Workspace hosted-domain claim. A user row is created with the REQUESTER role on first sign-in. A deactivated user (`active = false`) is refused.

- The session cookie holds only the user id. Roles are read from the database on every request, so a deactivated user or a role change takes effect immediately.
- `proxy.ts` is a first, optimistic check (signed-out pages go to `/login`, signed-out API calls get 401). It is **not** a security boundary.
- **Static shell.** The layout is static (sidebar frame, navigation). Each page wraps its request-time work in its own `<Suspense>` with a skeleton, so navigation is instant. Next.js fails the build if a page reads the session outside a boundary, and `npm run check:shell` fails if the shell loses the app frame.
- **Every page and API route must check the user itself** with `requireUser()` / `getCurrentUser()` (`src/shared/auth/current-user.ts`). A layout cannot protect its pages, because Next.js renders them separately. `src/shared/auth/guards.test.ts` fails when a page or route forgets.
- Local development without Google: set `ENABLE_DEMO_LOGIN=yes` in `.env.local`, run `npm run db:seed`, and pick a demo user on `/login`. The app refuses to start with this flag when `NODE_ENV=production`.
- Production needs `AUTH_SECRET` and `AUTH_URL`. Google credentials are added in `.env.local` (never committed).

## Database (local)

Needs Docker. Postgres 17 runs on `127.0.0.1:5432`.

```bash
cp .env.example .env.local
npm run db:up        # start Postgres (creates `helpdesk` and `helpdesk_test`)
npm run db:migrate   # create/apply migrations to the dev database AND regenerate the Prisma client (restart `npm run dev` afterwards)
npm run db:seed:catalog # request types (7 categories, 28 sub-categories). Safe for production: no users, only adds what is missing. `-- --overwrite` resets rows to the defaults
npm run db:seed      # catalog + demo groups and users (idempotent, all @helpdesk.test)
npm run test:db      # tests including database integration (needs the test DB migrated)
npm run db:down
```

Migrate the test database once: `DATABASE_URL=postgresql://helpdesk:helpdesk@localhost:5432/helpdesk_test npm run db:deploy`.
Demo data: 4 groups (IT Help Desk, DevOps, HR, Admin) and 13 users defined in `src/shared/seed/demo-data.ts`
(admin, VP, manager, 2 requesters, a lead and an agent per group). Emails use the reserved `.test` domain.
Seeding again resets these demo records and never deletes other data. It refuses to run with `NODE_ENV=production`.

Without `TEST_DATABASE_URL`, `npm test` skips the integration tests.
