import { Suspense } from "react";
import { Button } from "@/shared/ui/button";
import { isDemoLoginEnabled } from "@/shared/auth/config";
import { safeRedirectPath } from "@/shared/auth/redirect";
import { getEnv } from "@/shared/server/env";
import { DEMO_USERS } from "@/shared/seed/demo-data";
import { demoSignIn, googleSignIn } from "./actions";

export const metadata = { title: "Sign in — Helpdesk" };

// Fixed messages only. The raw `error` value from the URL is never shown.
const MESSAGES: Record<string, string> = {
  AccessDenied: "That Google account is not allowed. Use your company account.",
  CredentialsSignin: "Demo sign-in failed.",
  Configuration: "Sign-in is not set up correctly. Contact the administrator.",
};

export default function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; callbackUrl?: string }> }) {
  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="hidden flex-col justify-between bg-topbar p-10 text-topbar-foreground lg:flex">
        <div className="font-display text-lg font-bold text-white">Helpdesk</div>
        <div>
          <h1 className="max-w-md text-[34px] leading-tight font-bold text-white">IT, HR, and Admin support — in one place.</h1>
          <p className="mt-4 max-w-md text-sm opacity-80">
            Describe your issue in plain language. The assistant drafts the request and routes it to the right team.
          </p>
        </div>
        <div className="label-mono opacity-60">Internal use only</div>
      </section>
      <section className="flex items-center justify-center p-6">
        <Suspense fallback={<div className="h-48 w-full max-w-sm" />}>
          <LoginCard searchParams={searchParams} />
        </Suspense>
      </section>
    </main>
  );
}

async function LoginCard({ searchParams }: { searchParams: Promise<{ error?: string; callbackUrl?: string }> }) {
  const { error, callbackUrl } = await searchParams;
  const env = getEnv();
  const next = safeRedirectPath(callbackUrl);
  const message = error ? (MESSAGES[error] ?? "Sign-in failed. Try again.") : null;
  const demo = isDemoLoginEnabled(env);

  return (
    <div className="w-full max-w-sm rounded-lg border bg-card p-6 shadow-sm">
      <h2 className="text-lg font-bold">Sign in</h2>
      <p className="mt-1 text-sm text-muted-foreground">Use your {env.ALLOWED_EMAIL_DOMAIN} Google account to continue.</p>

      {message && (
        <p role="alert" className="mt-4 rounded-md bg-pill-red/10 px-3 py-2 text-sm text-pill-red">
          {message}
        </p>
      )}

      <form action={googleSignIn} className="mt-5">
        <input type="hidden" name="callbackUrl" value={next} />
        <Button type="submit" variant="outline" className="w-full">
          Continue with Google
        </Button>
      </form>

      {demo && (
        <form action={demoSignIn} className="mt-6 border-t pt-4">
          <p className="label-mono text-orange-deep">Demo login · development only</p>
          <input type="hidden" name="callbackUrl" value={next} />
          <label className="sr-only" htmlFor="demo-email">Demo user</label>
          <select id="demo-email" name="email" className="mt-2 w-full rounded-md border bg-card px-3 py-2 text-sm">
            {DEMO_USERS.map((u) => (
              <option key={u.email} value={u.email}>
                {u.name} — {u.roles.join(", ").toLowerCase()}
              </option>
            ))}
          </select>
          <Button type="submit" className="mt-3 w-full">
            Sign in as demo user
          </Button>
        </form>
      )}
    </div>
  );
}
