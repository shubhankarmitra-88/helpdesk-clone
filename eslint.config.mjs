import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// IMPORTANT: in ESLint's flat config, when two blocks set `no-restricted-syntax` for the same file, the LATER one
// REPLACES the earlier one. So every file gets exactly ONE block with the selectors that apply to it.
// src/lint-rules.test.ts checks that all the rules below are active together.

// Who may do what is decided in ONE place: src/shared/auth/policy.ts (docs/engineering/TECH_DESIGN.md §4).
// A role check anywhere else drifts out of date and is not covered by the permission matrix test.
// Use can() / assertCan() instead.
const NO_ROLE_CHECKS = [
  {
    selector: "CallExpression[callee.property.name=/^(includes|some|every|find|indexOf)$/][callee.object.property.name='roles']",
    message: "Do not check roles here. Use can() / assertCan() from src/shared/auth/policy.ts.",
  },
  {
    selector: "MemberExpression[computed=true][object.property.name='roles']",
    message: "Do not read roles by index. Use can() / assertCan() from src/shared/auth/policy.ts.",
  },
];

// `map[name] ??= []` crashes when `name` is "__proto__" or "constructor" (it reads the inherited object, then calls
// push on it). Names often come from a client. Use a Map, or FieldErrorCollector (src/shared/server/errors.ts).
const NO_COMPUTED_NULLISH_ASSIGN = [
  {
    selector: "AssignmentExpression[operator='??='][left.type='MemberExpression'][left.computed=true]",
    message: "`obj[name] ??= ...` breaks for names like __proto__. Use a Map or FieldErrorCollector.",
  },
];

// A test hook that returns a function is treated as cleanup and called after the test.
// `beforeEach(() => mock.mockClear())` returns the mock, so the mock runs again as "cleanup".
// Use a block body: `beforeEach(() => { mock.mockClear(); })`.
const TEST_HOOKS_NEED_BLOCK_BODY = [
  {
    selector: "CallExpression[callee.name=/^(beforeEach|afterEach|beforeAll|afterAll)$/] > ArrowFunctionExpression[expression=true]",
    message: "Test hooks must use a block body. A returned value (a function) is run as cleanup. Write `() => { ... }`.",
  },
];

// Prisma's `contains`, `startsWith` and `endsWith` do NOT escape the LIKE wildcards % and _. A search for "%" then matches
// everything. The safe form is `{ title: ilike(text) }` from src/features/tickets/server/like.ts, the only file that may write them.
const NO_RAW_LIKE = [
  {
    selector: "Property[key.name=/^(contains|startsWith|endsWith)$/]",
    message: "Do not write contains/startsWith/endsWith here: Prisma does not escape % and _. Use ilike() from src/features/tickets/server/like.ts.",
  },
];

const restricted = (...groups) => ["error", ...groups.flat()];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "src/generated/**",
  ]),
  {
    // Normal source files: no role checks, no obj[name] ??= ..., no raw contains/startsWith/endsWith
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/shared/auth/policy.ts", "src/features/tickets/server/like.ts", "**/*.test.{ts,tsx}"],
    rules: { "no-restricted-syntax": restricted(NO_ROLE_CHECKS, NO_COMPUTED_NULLISH_ASSIGN, NO_RAW_LIKE) },
  },
  {
    // The policy is the one place that checks roles.
    files: ["src/shared/auth/policy.ts"],
    rules: { "no-restricted-syntax": restricted(NO_COMPUTED_NULLISH_ASSIGN, NO_RAW_LIKE) },
  },
  {
    // The LIKE helper is the one place that writes `contains`.
    files: ["src/features/tickets/server/like.ts"],
    rules: { "no-restricted-syntax": restricted(NO_ROLE_CHECKS, NO_COMPUTED_NULLISH_ASSIGN) },
  },
  {
    files: ["scripts/**/*.mjs", "prisma/**/*.ts"],
    rules: { "no-restricted-syntax": restricted(NO_COMPUTED_NULLISH_ASSIGN) },
  },
  {
    // Tests may check roles and use any assignment, but their hooks need a block body.
    files: ["**/*.test.{ts,tsx}"],
    rules: { "no-restricted-syntax": restricted(TEST_HOOKS_NEED_BLOCK_BODY) },
  },
]);

export default eslintConfig;
