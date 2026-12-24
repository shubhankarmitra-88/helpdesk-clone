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

## Database (local)

Needs Docker. Postgres 17 runs on `127.0.0.1:5432`.

```bash
cp .env.example .env.local
npm run db:up        # start Postgres (creates `helpdesk` and `helpdesk_test`)
npm run db:migrate   # create/apply migrations to the dev database
npm run test:db      # tests including database integration (needs the test DB migrated)
npm run db:down
```

Migrate the test database once: `DATABASE_URL=postgresql://helpdesk:helpdesk@localhost:5432/helpdesk_test npm run db:deploy`.
Without `TEST_DATABASE_URL`, `npm test` skips the integration tests.
