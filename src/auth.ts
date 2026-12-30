import NextAuth from "next-auth";
import { createAuthConfig } from "@/shared/auth/config";
import { getDb } from "@/shared/server/db";
import { getEnv } from "@/shared/server/env";
import { getLogger } from "@/shared/server/log";

// Lazy form: the config (and so the environment) is read per request, not when this file is imported.
export const { handlers, auth, signIn, signOut } = NextAuth(() =>
  createAuthConfig({ env: getEnv(), getDb, log: getLogger() }),
);
