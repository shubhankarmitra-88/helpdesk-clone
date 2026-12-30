# Shift left: turn every mistake into a check

The idea comes from Addy Osmani. When you catch a mistake, do two things: fix it, then fix the process that let it through. Move the check as early as the point where the bug could first have been caught.

## The loop

1. **Fix the bug.**
2. **Ask:** what is the earliest check that could have caught this? Prefer, in this order: a type, a lint rule, a test, a CI step, a design check, and last a line in `CLAUDE.md`.
3. **Add that check** in the same pull request.
4. **Show it fails without the fix.** Revert the fix, run the check, see it red, restore the fix. A check is not a check until you have seen it fail.
5. **Report it** in the pull request: what slipped, which check catches it now, and the red/green proof.
6. **Delete `CLAUDE.md` lines** that a check now covers. A line in `CLAUDE.md` is a request. A failing build is a check.

Prompt to trigger it: "Fix this and shift left. What could have caught this before I did? Add that, and show me that it fails without your fix."

## Checks we have, and the mistake behind each

| What slipped | Check now | Where |
|---|---|---|
| A page ran for a deactivated user because only the layout checked the user | Every page and API route must call `requireUser()` / `getCurrentUser()` | `src/shared/auth/guards.test.ts` |
| `/.//evil.com` turned into `//evil.com` (open redirect) | Tests for dot segments; the result is checked again after normalizing | `src/shared/auth/redirect.test.ts` |
| `proxy.ts` exported a Promise. Build and unit tests passed; every request returned 500 | Start the built app and send real requests | `scripts/smoke.mjs` (`npm run smoke`, in CI) |
| Demo login could be switched on in production | The app refuses to start with it; unit test and smoke test | `src/shared/server/env.ts`, `scripts/smoke.mjs` |
| One blank `<Suspense>` hid the whole app, so every navigation flashed blank | The built shell of each signed-in page must contain the app frame; Next.js also fails the build for a page without its own boundary | `scripts/check-shell.mjs` (`npm run check:shell`, in CI) |
| `beforeEach(() => mock.mockClear())` ran the mock again as "cleanup" | Test hooks must have a block body | `eslint.config.mjs` |
| npm 11 dropped an entry from the lockfile that npm 12 needs; CI failed twice | The lockfile must pass the newest npm | `npm run check:lock` (first CI step) |
| An API route could be added without the sign-in check, or with a bare exported function | The scanner flags any non-public route whose HTTP methods are not exported through `handleAuthed()`, and any server action file without a user check | `src/shared/auth/guard-scan.ts`, `guards.test.ts` |
| The proxy's 401 had no `requestId`, unlike every other API error | The smoke test checks the shape and that body and header match | `scripts/smoke.mjs` |
| A running dev server kept an old Prisma client after `prisma generate` and answered 500 ("reading 'findMany'" of undefined) | `getDb()` rebuilds the client when the generated class changes (tested by simulating a regenerate); `db:migrate` now also runs `prisma generate` | `src/shared/server/db.ts`, `src/shared/server/db-singleton.test.ts`, `package.json` |
| A "rolls back" test failed before any write, so it did not prove the transaction | A test where a LATER write fails after earlier writes succeeded | `src/features/catalog/server/seed.integration.test.ts` |
| Text with a NUL character would make the ticket insert fail with a 500 (Postgres cannot store it) | The validator rejects control characters; tests for NUL, DEL, bell, and for tabs/line breaks where they are allowed | `src/features/catalog/server/validate.test.ts` |
| Postgres `lpad` cuts a number longer than the width, so a naive code generator would repeat a code at ticket 1,000,000 | The code function uses the plain number from one million on; a test sets the sequence to 999,998 and creates three tickets | `prisma/migrations/*_add_tickets`, `src/features/tickets/server/schema.integration.test.ts` |
| A foreign-key test passed for the wrong reason: another table blocked the delete | Tests use rows that only the ticket depends on, and a mutation (the key set to CASCADE) must make them fail | `src/features/tickets/server/schema.integration.test.ts` |
| Prisma fills in defaults itself, so a missing database default hid | A raw INSERT test (no Prisma) checks code, priority, extra, version and times | `src/features/tickets/server/schema.integration.test.ts` |
| The history was ordered by timestamps from the app server's clock (with a "+1 ms" trick for ties), so two servers could disagree about the order | `AuditEvent.seq`, a database sequence; the history is always sorted by `seq`. Tests write events with clocks that disagree | `prisma/migrations/*_add_audit_event_seq`, `src/features/tickets/server/workflow/apply.integration.test.ts` |
| Someone could change a ticket's status with a plain `db.ticket.update`, skipping the rules and the history | A scanner test fails on `ticket.update/updateMany/upsert/delete/deleteMany` and on raw SQL against "Ticket" outside `apply.ts` | `src/features/tickets/server/workflow/write-scan.ts`, `guards.test.ts` |
| An unknown-field name such as `__proto__` crashed the error collector (`errors[name] ??= []` reads the inherited object) | `FieldErrorCollector` (a Map inside); a lint rule bans `obj[name] ??= ...`; tests send `__proto__` and `constructor` as field names, query names and zod paths | `src/shared/server/errors.ts`, `eslint.config.mjs`, `src/features/tickets/server/*.test.ts`, `src/shared/server/http.test.ts` |
| Adding a lint rule silently switched off another: ESLint flat config REPLACES `no-restricted-syntax` when two blocks match a file | One block per file kind with all its selectors, and a test that lints sample code at virtual paths and checks every rule is active together | `eslint.config.mjs`, `src/lint-rules.test.ts` |
| A search for `%` matched every ticket, and `L_ptop` matched "Laptop": Prisma's `contains` does not escape the LIKE wildcards `%` and `_` (found by a test written before the code) | `ilike()` is the one safe way to search text; an ESLint rule bans a raw `contains`, `startsWith` and `endsWith` everywhere else; tests search for `%`, `_` and a backslash | `src/features/tickets/server/like.ts`, `eslint.config.mjs`, `src/lint-rules.test.ts`, `service.integration.test.ts` |
| After "Clear filters" the form still showed the old choices (React keeps what was typed when a default value changes), so the list and the form disagreed (found by driving a real Chrome) | `syncFormValues()` copies the filters of the address into the fields when it changes (only fields that differ); unit tests for the function and for how the component is wired | `src/features/tickets/components/filter-form.tsx`, `filter-bar.test.tsx` |
| A status without a label or a card would show as a blank badge | `Record<TicketStatus, ...>` for labels, colors and cards: a new status does not compile until it is placed | `src/features/tickets/lib/ticket-labels.ts`, `src/features/tickets/server/stats.ts` |
| Role checks scattered through the code drift from the rules | An ESLint rule bans `roles.includes(...)` and similar outside `policy.ts`; the permission matrix test covers every rule | `eslint.config.mjs`, `src/shared/auth/policy.test.ts` |
| A race test never raced | A deterministic test with a fake database that raises the collision | `src/shared/auth/users.test.ts` |

## Rules of thumb

- A mutation check is part of writing any test: break the code on purpose and confirm a test fails. Survivors are missing tests (C1 found three: sub-category positions, duplicate names, a disconnect that must not leave an unhandled rejection).
- Sort a ticket's history by `seq`, never by `createdAt`. `seq` is a BigInt: send it to a client as a string or number (`JSON.stringify` cannot write a BigInt).
- A mutation script must restore the file in a `finally` block and keep its backup outside any cleanup command. Use the safe runner pattern: back up, mutate, test, restore, then check the file is byte-for-byte identical.
- To mutation-test a DATABASE rule (constraint, trigger, key), change the schema directly (`ALTER TABLE ...`), run the tests, restore, and compare a snapshot of constraints, indexes, triggers and functions before and after.
- `vi.fn()` hides unhandled rejections (it attaches its own handler). To test "no unhandled rejection", use a plain function.
- Do not add `use cache` to `getCurrentUser()`. It must stay fresh so a deactivated user loses access at once.
- Change dependencies with `npx npm@latest install ...`, not npm 11, to keep the lockfile valid.
- Some things cannot be checked (project context, subjective choices). Those go in `CLAUDE.md`.
