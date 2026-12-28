/**
 * Accepts only a same-site path for "go here after sign-in". Everything else becomes "/".
 * Blocks open redirects such as "//evil.com", "/\\evil.com", "https://evil.com" and "javascript:".
 */
export function safeRedirectPath(value: unknown, fallback = "/"): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 2048) return fallback;
  if (!value.startsWith("/")) return fallback;
  if (value.startsWith("//") || value.startsWith("/\\")) return fallback;
  if (/[\u0000-\u001f\u007f]/.test(value)) return fallback; // control characters (header injection)
  // A path that, once resolved, leaves our origin is not safe.
  try {
    const resolved = new URL(value, "http://internal.invalid");
    if (resolved.origin !== "http://internal.invalid") return fallback;
    const normalized = resolved.pathname + resolved.search + resolved.hash;
    // Dot segments and backslashes can turn a safe-looking path into "//host" once normalized
    // ("/.//evil.com" -> "//evil.com"). Check the final value again.
    if (normalized.startsWith("//") || normalized.startsWith("/\\")) return fallback;
    return normalized;
  } catch {
    return fallback;
  }
}
