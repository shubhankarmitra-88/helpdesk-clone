/**
 * Reads source text and reports pages, API routes and server actions that skip the user check.
 * Used by guards.test.ts on the real files. It works on plain strings so it can be tested with made-up sources.
 *
 * Limits: it is a text scan, not a type check. It looks at what is exported and at which guard names appear in code
 * (comments and string contents are ignored). It cannot prove a guard runs on every code path.
 */

export type Violation = { file: string; rule: "page" | "route" | "action"; detail: string };

export type AuditOptions = {
  publicPages: ReadonlySet<string>;
  publicRoutes: ReadonlySet<string>;
  publicActionFiles: ReadonlySet<string>;
};

const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;
const METHOD_NAMES = HTTP_METHODS.join("|");
const PAGE_GUARD = /\b(requireUser|getCurrentUser)\s*\(/;

/** Returns the source without comments, and a second copy where string contents are also blanked. */
export function stripSource(source: string): { noComments: string; code: string } {
  let noComments = "";
  let code = "";
  let i = 0;
  const n = source.length;
  while (i < n) {
    const c = source[i];
    const next = source[i + 1];
    if (c === "/" && next === "/") {
      while (i < n && source[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && next === "*") {
      i += 2;
      while (i < n && !(source[i] === "*" && source[i + 1] === "/")) {
        if (source[i] === "\n") {
          noComments += "\n";
          code += "\n";
        }
        i++;
      }
      i += 2;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      const quote = c;
      noComments += c;
      code += c;
      i++;
      while (i < n && source[i] !== quote) {
        if (source[i] === "\\") {
          noComments += source[i] + (source[i + 1] ?? "");
          code += "  ";
          i += 2;
          continue;
        }
        noComments += source[i];
        code += source[i] === "\n" ? "\n" : " ";
        i++;
      }
      noComments += quote;
      code += quote;
      i++;
      continue;
    }
    noComments += c;
    code += c;
    i++;
  }
  return { noComments, code };
}

const isPage = (file: string) => /(^|\/)page\.tsx$/.test(file);
const isRoute = (file: string) => /(^|\/)route\.ts$/.test(file);
const hasUseServer = (noComments: string) => /^\s*(["'])use server\1/.test(noComments);

function unwrappedMethods(code: string): string[] {
  const bad = new Set<string>();

  // export function GET() {}  /  export async function GET() {}
  for (const m of code.matchAll(new RegExp(`\\bexport\\s+(?:async\\s+)?function\\s+(${METHOD_NAMES})\\b`, "g"))) bad.add(m[1]);

  // export const GET = <anything except handleAuthed(...)>
  for (const m of code.matchAll(new RegExp(`\\bexport\\s+const\\s+(${METHOD_NAMES})\\s*=(?!\\s*handleAuthed\\s*(?:<[^()]*>)?\\s*\\()`, "g"))) bad.add(m[1]);

  // export const { GET, POST } = handlers
  for (const m of code.matchAll(/\bexport\s+(?:const|let|var)\s*\{([^}]*)\}/g)) {
    for (const name of m[1].split(",").map((s) => s.trim().split(/\s*:\s*/)[0].trim())) if ((HTTP_METHODS as readonly string[]).includes(name)) bad.add(name);
  }

  // export { GET } from "./x"  /  export { handler as GET }
  for (const m of code.matchAll(/\bexport\s*\{([^}]*)\}/g)) {
    for (const part of m[1].split(",")) {
      const names = part.trim().split(/\s+as\s+/).map((s) => s.trim());
      for (const name of names) if ((HTTP_METHODS as readonly string[]).includes(name)) bad.add(name);
    }
  }
  return HTTP_METHODS.filter((m) => bad.has(m));
}

export function auditSources(files: Readonly<Record<string, string>>, options: AuditOptions): Violation[] {
  const violations: Violation[] = [];
  for (const file of Object.keys(files).sort()) {
    const { noComments, code } = stripSource(files[file]);

    if (isPage(file)) {
      if (!options.publicPages.has(file) && !PAGE_GUARD.test(code)) {
        violations.push({ file, rule: "page", detail: "A page must call requireUser() or getCurrentUser() itself (a layout is not a guard)." });
      }
      continue;
    }

    if (isRoute(file)) {
      if (options.publicRoutes.has(file)) continue;
      const bad = unwrappedMethods(code);
      if (bad.length) violations.push({ file, rule: "route", detail: `HTTP method(s) not exported through handleAuthed(): ${bad.join(", ")}` });
      continue;
    }

    if (hasUseServer(noComments) && !options.publicActionFiles.has(file) && !PAGE_GUARD.test(code)) {
      violations.push({ file, rule: "action", detail: "A server action file must call requireUser() or getCurrentUser()." });
    }
  }
  return violations;
}
