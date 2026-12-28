"use server";

import { notFound } from "next/navigation";
import { signIn } from "@/auth";
import { isDemoLoginEnabled } from "@/server/auth/config";
import { safeRedirectPath } from "@/server/auth/redirect";
import { getEnv } from "@/server/env";

export async function googleSignIn(formData: FormData) {
  await signIn("google", { redirectTo: safeRedirectPath(formData.get("callbackUrl")) });
}

export async function demoSignIn(formData: FormData) {
  if (!isDemoLoginEnabled(getEnv())) notFound(); // not even a hint that this exists
  await signIn("demo", {
    email: String(formData.get("email") ?? ""),
    redirectTo: safeRedirectPath(formData.get("callbackUrl")),
  });
}
