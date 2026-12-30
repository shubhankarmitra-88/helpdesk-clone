import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { auth } from "@/auth";
import { loadActiveUser } from "@/shared/auth/active-user";
import type { CurrentUser } from "@/shared/auth/active-user";
import { getDb } from "@/shared/server/db";

export type { CurrentUser };

/**
 * The signed-in user, from the session cookie plus a database check on every call.
 * The check means a deactivated user or a changed role takes effect immediately.
 * `cache` shares the result within one request (sidebar and page), so the database is asked once.
 * It is NOT kept between requests, so nothing here can go stale.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  // Wait for a real request. Next.js may render a page ahead of time, and Auth.js makes random values when it starts.
  await connection();
  const session = await auth();
  return loadActiveUser(getDb(), session?.user?.id);
});

/** For pages: sends anonymous visitors to the login page. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}
