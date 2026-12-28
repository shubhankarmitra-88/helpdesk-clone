export type GoogleProfile = {
  email?: unknown;
  email_verified?: unknown;
  hd?: unknown;
  name?: unknown;
};

export type GoogleDecision =
  | { ok: true; email: string; name: string }
  | { ok: false; reason: "no_email" | "email_not_verified" | "wrong_domain" | "wrong_hosted_domain" };

/**
 * Decides whether a Google account may sign in. All three must hold:
 * 1. Google says the email is verified.
 * 2. The part after the last "@" equals the allowed domain exactly
 *    (so "evil@digit88.com.attacker.io" and "x@sub.digit88.com" are rejected).
 * 3. The hosted-domain claim `hd` equals the allowed domain (a real Workspace account,
 *    not a personal Gmail address that happens to forward).
 */
export function decideGoogleProfile(profile: GoogleProfile | undefined, allowedDomain: string): GoogleDecision {
  const raw = typeof profile?.email === "string" ? profile.email.trim().toLowerCase() : "";
  if (!raw || raw.lastIndexOf("@") < 1) return { ok: false, reason: "no_email" };
  if (profile?.email_verified !== true) return { ok: false, reason: "email_not_verified" };

  const domain = raw.slice(raw.lastIndexOf("@") + 1);
  if (domain !== allowedDomain.toLowerCase()) return { ok: false, reason: "wrong_domain" };

  const hd = typeof profile?.hd === "string" ? profile.hd.trim().toLowerCase() : "";
  if (hd !== allowedDomain.toLowerCase()) return { ok: false, reason: "wrong_hosted_domain" };

  const name = typeof profile?.name === "string" && profile.name.trim() ? profile.name.trim() : raw.slice(0, raw.lastIndexOf("@"));
  return { ok: true, email: raw, name };
}
