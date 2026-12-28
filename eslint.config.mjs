import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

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
    // A test hook that returns a function is treated as cleanup and called after the test.
    // `beforeEach(() => mock.mockClear())` returns the mock, so the mock runs again as "cleanup".
    // Use a block body: `beforeEach(() => { mock.mockClear(); })`.
    files: ["**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "CallExpression[callee.name=/^(beforeEach|afterEach|beforeAll|afterAll)$/] > ArrowFunctionExpression[expression=true]",
          message:
            "Test hooks must use a block body. A returned value (a function) is run as cleanup. Write `() => { ... }`.",
        },
      ],
    },
  },
]);

export default eslintConfig;
