import { z } from "zod";

// Empty strings (for example `APP_URL=` in a .env file) count as "not set".
const blankIsUnset = (value: unknown) => (value === "" ? undefined : value);

const baseSchema = z.object({
  NODE_ENV: z.preprocess(blankIsUnset, z.enum(["development", "test", "production"]).default("development")),
  LOG_LEVEL: z.preprocess(
    blankIsUnset,
    z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  ),
  // Name of the running release (a tag or commit), set by the deployment. It is written on every log line.
  RELEASE: z.preprocess(blankIsUnset, z.string().max(100).optional()),
  // Folder for uploaded files (src/shared/server/storage.ts). Required in production, on a permanent disk.
  STORAGE_DIR: z.preprocess(blankIsUnset, z.string().optional()),
  // Email (src/shared/server/mail.ts, sent by `npm run worker`). Both or neither.
  MAILEROO_API_KEY: z.preprocess(blankIsUnset, z.string().optional()),
  MAIL_FROM: z.preprocess(blankIsUnset, z.email().optional()),
  APP_URL: z.preprocess(blankIsUnset, z.url().optional()),
  // Required by the database layer (src/shared/server/db.ts), checked there on first use.
  DATABASE_URL: z.preprocess(blankIsUnset, z.url({ protocol: /^postgres(ql)?$/ }).optional()),

  // Sign-in (src/auth.ts). AUTH_SECRET signs the session cookie: 32+ characters.
  AUTH_SECRET: z.preprocess(blankIsUnset, z.string().min(32, "must be at least 32 characters").optional()),
  // Public base URL of the app. Auth.js reads it itself; production refuses to start without it,
  // because trusting the Host header would let an attacker steer sign-in redirects.
  AUTH_URL: z.preprocess(blankIsUnset, z.url().optional()),
  AUTH_GOOGLE_ID: z.preprocess(blankIsUnset, z.string().optional()),
  AUTH_GOOGLE_SECRET: z.preprocess(blankIsUnset, z.string().optional()),
  // Only addresses on this domain may sign in. Lowercase host name, no "@".
  ALLOWED_EMAIL_DOMAIN: z.preprocess(
    (v) => (v === "" ? undefined : typeof v === "string" ? v.trim().toLowerCase() : v),
    z.string().regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/, "must be a domain like example.com").default("digit88.com"),
  ),
  // Dev-only shortcut that signs in as a seeded demo user. Exactly "yes" turns it on.
  ENABLE_DEMO_LOGIN: z.preprocess(blankIsUnset, z.enum(["yes"]).optional()),
});

const schema = baseSchema.superRefine((env, ctx) => {
  if (Boolean(env.MAILEROO_API_KEY) !== Boolean(env.MAIL_FROM)) {
    ctx.addIssue({ code: "custom", path: [env.MAIL_FROM ? "MAILEROO_API_KEY" : "MAIL_FROM"], message: "is required: set MAILEROO_API_KEY and MAIL_FROM together" });
  }
  if (env.NODE_ENV === "production") {
    if (!env.AUTH_SECRET) {
      ctx.addIssue({ code: "custom", path: ["AUTH_SECRET"], message: "is required when NODE_ENV=production" });
    }
    if (!env.AUTH_URL) {
      ctx.addIssue({ code: "custom", path: ["AUTH_URL"], message: "is required when NODE_ENV=production" });
    }
    if (!env.STORAGE_DIR) {
      ctx.addIssue({ code: "custom", path: ["STORAGE_DIR"], message: "is required when NODE_ENV=production" });
    }
    if (env.ENABLE_DEMO_LOGIN) {
      ctx.addIssue({ code: "custom", path: ["ENABLE_DEMO_LOGIN"], message: "must not be set when NODE_ENV=production" });
    }
  }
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
