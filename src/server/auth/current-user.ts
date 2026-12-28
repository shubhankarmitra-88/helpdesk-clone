import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { loadActiveUser } from "@/server/auth/active-user";
import type { CurrentUser } from "@/server/auth/active-user";
import { getDb } from "@/server/db";

export type { CurrentUser };

/**
 * The signed-in user, from the session cookie plus a database check on every call.
 * The check means a deactivated user or a changed role takes effect immediately.
 */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const session = await auth();
  return loadActiveUser(getDb(), session?.user?.id);
}

/** For pages: sends anonymous visitors to the login page. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}
