import { z } from "zod";

// Empty strings (for example `APP_URL=` in a .env file) count as "not set".
const blankIsUnset = (value: unknown) => (value === "" ? undefined : value);

const schema = z.object({
  NODE_ENV: z.preprocess(blankIsUnset, z.enum(["development", "test", "production"]).default("development")),
  LOG_LEVEL: z.preprocess(
    blankIsUnset,
    z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  ),
  APP_URL: z.preprocess(blankIsUnset, z.url().optional()),
  // Required by the database layer (src/server/db.ts), checked there on first use.
  DATABASE_URL: z.preprocess(blankIsUnset, z.url({ protocol: /^postgres(ql)?$/ }).optional()),
});

export type Env = z.infer<typeof schema>;

export class EnvError extends Error {
  constructor(public readonly variables: string[], message: string) {
    super(message);
    this.name = "EnvError";
  }
}

/**
 * Validates an environment object. The error lists variable names and reasons only.
 * It never includes the values, so secrets cannot leak into logs.
 */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = schema.safeParse(source);
  if (result.success) return result.data;

  const variables = [...new Set(result.error.issues.map((issue) => String(issue.path[0])))];
  const lines = result.error.issues.map((issue) => ` - ${String(issue.path[0])}: ${issue.message}`);
  throw new EnvError(variables, `Invalid environment variables:\n${lines.join("\n")}`);
}

let cached: Env | undefined;

/** Parses `process.env` once, on first use (not at import time, so `next build` does not need secrets). */
export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}
