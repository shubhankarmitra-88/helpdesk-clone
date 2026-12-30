import type { NextAuthConfig } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import type { PrismaClient } from "@/generated/prisma/client";
import type { Env } from "@/shared/server/env";
import { decideGoogleProfile } from "@/shared/auth/google";
import { findOrCreateUserForLogin } from "@/shared/auth/users";
import { DEMO_USERS } from "@/shared/seed/demo-data";

type Logger = { warn: (obj: object, msg: string) => void };

export const SESSION_MAX_AGE_SECONDS = 12 * 60 * 60;

/** True only for development/test with the explicit switch. env.ts already refuses it in production. */
export function isDemoLoginEnabled(env: Pick<Env, "NODE_ENV" | "ENABLE_DEMO_LOGIN">): boolean {
  return env.ENABLE_DEMO_LOGIN === "yes" && env.NODE_ENV !== "production";
}

/**
 * Builds the Auth.js config. `env`, `getDb` and `log` are passed in so tests can replace them.
 * Sessions are signed JWT cookies that hold only the user id. Roles are read from the database on each
 * request, so removing a role or deactivating a user takes effect at once.
 */
export function createAuthConfig(deps: { env: Env; getDb: () => PrismaClient; log: Logger }): NextAuthConfig {
  const { env, getDb, log } = deps;
  const demo = isDemoLoginEnabled(env);

  const providers: NextAuthConfig["providers"] = [
    Google({
      clientId: env.AUTH_GOOGLE_ID,
      clientSecret: env.AUTH_GOOGLE_SECRET,
      // `hd` only hints the account chooser. The real check is in the signIn callback below.
      authorization: { params: { hd: env.ALLOWED_EMAIL_DOMAIN, prompt: "select_account" } },
    }),
  ];

  if (demo) {
    const demoEmails = new Set(DEMO_USERS.map((u) => u.email));
    providers.push(
      Credentials({
        id: "demo",
        name: "Demo login",
        credentials: { email: {} },
        async authorize(credentials) {
          const email = typeof credentials?.email === "string" ? credentials.email.trim().toLowerCase() : "";
          if (!demoEmails.has(email)) return null; // only the seeded demo people
          const user = await getDb().user.findFirst({ where: { email, active: true } });
          return user ? { id: user.id, email: user.email, name: user.name } : null;
        },
      }),
    );
  }

  return {
    providers,
    secret: env.AUTH_SECRET,
    session: { strategy: "jwt", maxAge: SESSION_MAX_AGE_SECONDS },
    pages: { signIn: "/login", error: "/login" },
    callbacks: {
      async signIn({ user, account, profile }) {
        if (account?.provider === "demo") return demo;

        if (account?.provider === "google") {
          const decision = decideGoogleProfile(profile, env.ALLOWED_EMAIL_DOMAIN);
          if (!decision.ok) {
            log.warn({ provider: "google", reason: decision.reason }, "sign-in rejected");
            return false;
          }
          const result = await findOrCreateUserForLogin(getDb(), { email: decision.email, name: decision.name });
          if (result.status === "inactive") {
            log.warn({ provider: "google", reason: "inactive_user" }, "sign-in rejected");
            return false;
          }
          user.id = result.user.id; // our database id becomes the session subject
          return true;
        }

        log.warn({ provider: account?.provider ?? "unknown", reason: "unknown_provider" }, "sign-in rejected");
        return false;
      },

      async jwt({ token, user }) {
        if (user?.id) token.sub = user.id;
        return token;
      },

      async session({ session, token }) {
        if (token.sub) session.user.id = token.sub;
        return session;
      },
    },
  };
}
