import NextAuth from "next-auth";
import { createAuthConfig } from "@/server/auth/config";
import { getDb } from "@/server/db";
import { getEnv } from "@/server/env";
import { getLogger } from "@/server/log";

// Lazy form: the config (and so the environment) is read per request, not when this file is imported.
export const { handlers, auth, signIn, signOut } = NextAuth(() =>
  createAuthConfig({ env: getEnv(), getDb, log: getLogger() }),
);
