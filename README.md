# Helpdesk (clone)

Next.js app. See `../PRD.md`, `../TECH_DESIGN.md` and `../IMPLEMENTATION_PLAN.md`.

```bash
npm install
npm run dev        # http://localhost:3000  (token preview at /design)
npm run lint
npm run typecheck
npm test           # Vitest, Node 24+
npm run build
```

## API conventions

- Every route is wrapped in `handle()` (`src/server/http.ts`): adds an `x-request-id`, logs one JSON line per request, and returns errors as `{ "error": { "code", "message", "fields?", "requestId" } }`.
- Throw `AppError(code, message)` from `src/server/errors.ts` for expected failures. Unknown errors become a generic 500; details go to the log only.
- `GET /api/health` returns 200 when the database answers and 503 when it does not (use it as the deploy readiness check).
- Log level comes from `LOG_LEVEL`. Secrets (`password`, `token`, `authorization`, `cookie`) are redacted. Never log ticket text.

## Database (local)

Needs Docker. Postgres 17 runs on `127.0.0.1:5432`.

```bash
cp .env.example .env.local
npm run db:up        # start Postgres (creates `helpdesk` and `helpdesk_test`)
npm run db:migrate   # create/apply migrations to the dev database
npm run db:seed      # demo groups and users (idempotent, all @helpdesk.test)
npm run test:db      # tests including database integration (needs the test DB migrated)
npm run db:down
```

Migrate the test database once: `DATABASE_URL=postgresql://helpdesk:helpdesk@localhost:5432/helpdesk_test npm run db:deploy`.
Demo data: 4 groups (IT Help Desk, DevOps, HR, Admin) and 13 users defined in `src/server/seed/demo-data.ts`
(admin, VP, manager, 2 requesters, a lead and an agent per group). Emails use the reserved `.test` domain.
Seeding again resets these demo records and never deletes other data. It refuses to run with `NODE_ENV=production`.

Without `TEST_DATABASE_URL`, `npm test` skips the integration tests.
