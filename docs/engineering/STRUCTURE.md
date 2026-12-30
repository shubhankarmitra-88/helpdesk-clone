# Folder structure

Code is grouped by **feature**. `src/architecture.test.ts` enforces these rules.

```text
src/
  app/          pages and API routes only. They call into features/ and shared/.
  features/
    tickets/    server/ (and server/workflow/), components/, lib/
    approvals/  server/, components/, lib/
    queue/      server/, components/
    comments/   server/, components/
    catalog/    server/
    attachments/ server/, components/, lib/
    notifications/ server/, components/, lib/
  shared/       auth/, server/ (db, env, errors, http, log), ui/, layout/, lib/, seed/, testing/, types/
  auth.ts       Auth.js entry
  proxy.ts      Next.js proxy
```

- A new feature gets its own folder in `features/`, with `server/`, `components/` and `lib/` as needed.
- A feature may use `shared/` and other features.
- `shared/` does not use a feature. The one exception is the permission policy, which reads the ticket statuses.
- Tests are next to the file that they test.
