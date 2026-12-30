USE AST - 900

## Project

Internal helpdesk (IT, HR, Admin requests), a clone of the Digit88 helpdesk with improvements.
Next.js 16 (Cache Components), Prisma 7 + Postgres, Auth.js v5, Vitest. All docs are in `docs/` (start at `docs/README.md`).

- Work in small steps from `docs/engineering/IMPLEMENTATION_PLAN.md`. One PR per step. Update its Progress table when a step is done.
- Do not add a dependency without approval.
- After a schema change: `npm run db:migrate` (it also regenerates the Prisma client), then restart `npm run dev`.
- This Next.js version has breaking changes. Read `node_modules/next/dist/docs/` before writing Next code. See also @AGENTS.md.

## Shift left (method from Addy Osmani)

When a bug, review comment or failed run shows a mistake, do two things: fix it, then fix the process that let it through.

1. Ask: what is the EARLIEST check that could have caught this? Prefer, in this order:
   type > lint rule > test > CI step > design check > a line in this file.
2. Add that check in the same change as the fix.
3. Show the check FAILS without the fix. Revert the fix, run the check, see it red, restore the fix.
   A check is not a check until you have seen it fail.
4. Report it in the summary: what slipped, which check now catches it, and the red/green proof.
5. Delete lines from this file when a check covers them. Keep this file for project context and
   subjective decisions only. A line here is a request. A failing build is a check.

Prompt that triggers this: "Fix this and shift left. What could have caught this before I did?
Add that, and show me that it fails without your fix."

Checks that already exist (do not duplicate; extend them):
- `e2e/attachments.spec.ts`: a 12 MB upload arrives complete. A route that takes a body over 10 MB must be left out of
  the `proxy.ts` matcher and check the user itself.
- `src/architecture.test.ts`: code is grouped by feature (`docs/engineering/STRUCTURE.md`).
- `src/shared/auth/guards.test.ts` (scanner: `guard-scan.ts`): every page calls `requireUser()` / `getCurrentUser()`; every non-public API
  route exports each method through `handleAuthed()`; every server action file checks the user. New API routes use `handleAuthed`.
- Mutation checks on new tests: break the code on purpose, confirm a test fails.
- `.githooks/pre-push`: lint, typecheck and all tests run before every push. Do not use `--no-verify`.
- CI (`.github/workflows/ci.yml`): lockfile check, lint, typecheck, db migrate, tests, build, shell check, smoke, e2e.
- `scripts/smoke.mjs` (`npm run smoke`): starts the BUILT app and sends real requests. Catches bugs that
  only show at runtime (for example a proxy that builds fine and then returns 500 everywhere).
- `e2e/` (`npm run e2e`, Playwright, after build): the main flow through every role in a real Chrome against the built app.
  It fails on any browser error or 5xx answer. Run it with `TEST_DATABASE_URL`. A test that fails only sometimes has
  found something: read the server output before you change the test. Before a click, wait with `ready()`.
- `npm run check:shell` (`scripts/check-shell.mjs`): after build, the static shell of every signed-in page
  must contain the app frame. Catches "one blank Suspense hides the whole app" (the Next.js "Instant" warning).
  Pages read the session inside their own `<Suspense>`; the layout stays static. Do not add `use cache` to
  `getCurrentUser`: it must stay fresh so a deactivated user loses access at once.
- `src/lint-rules.test.ts`: every lint rule must be active together (a new rule can silently switch another off). Add a case there when you add a rule. Never write `obj[name] ??= ...`; use a Map or `FieldErrorCollector`.
- `eslint.config.mjs`: test hooks must have a block body (a returned function is run as cleanup). Role checks
  (`user.roles.includes(...)`) are banned outside `src/shared/auth/policy.ts`: use `can()` / `assertCan()`.
  A raw `contains` / `startsWith` / `endsWith` is banned (Prisma does not escape `%` and `_`): use `ilike()` from `src/features/tickets/server/like.ts`.
- `src/features/tickets/server/workflow/guards.test.ts`: a ticket is updated or deleted only through `applyTransition()` (`apply.ts`). Do not call `db.ticket.update*` elsewhere.
- `src/shared/auth/policy.test.ts`: hand-written permission matrix. Adding an action or status without a matrix row fails.
- `npm run check:lock`: lockfile must pass the newest npm. Never run `npm install` with npm 11 to change deps;
  use `npx npm@latest install ...`.
