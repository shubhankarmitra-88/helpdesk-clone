#!/usr/bin/env node
// Checks the static shell that `next build` writes for each signed-in page. Run after `npm run build`.
//
// Why: Next.js (Cache Components) prerenders a "static shell" and streams request-time content into it.
// If a layout reads the session and wraps everything in one blank <Suspense>, the shell is an empty
// placeholder: the sidebar and navigation vanish on every navigation ("Instant" warning in dev).
// This script fails when a page's shell does not contain the app frame (the sidebar has data-shell="app").
//
// It needs no browser. The official `instant()` Playwright check can replace it later.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const APP_DIR = "src/app";
const OUT_DIR = ".next/server/app";
const FRAME = 'data-shell="app"';

if (!existsSync(OUT_DIR)) {
  console.error("No build output. Run `npm run build` first.");
  process.exit(2);
}

const walk = (dir) => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));

// Pages inside the (app) route group are the signed-in pages.
const pages = walk(join(APP_DIR, "(app)"))
  .map((f) => relative(join(APP_DIR, "(app)"), f).split("\\").join("/"))
  .filter((f) => f === "page.tsx" || f.endsWith("/page.tsx"))
  .map((f) => f.replace(/\/?page\.tsx$/, ""));

const failures = [];
let checked = 0;
for (const route of pages) {
  if (route.includes("[")) continue; // dynamic routes have no single static shell
  const label = "/" + route;
  const file = join(OUT_DIR, route === "" ? "index.html" : `${route}.html`);
  if (!existsSync(file)) {
    failures.push(`${label}: no static shell was built (the route is fully dynamic)`);
    continue;
  }
  checked++;
  const html = readFileSync(file, "utf8");
  if (!html.includes(FRAME)) {
    failures.push(`${label}: the static shell has no app frame (${FRAME}). The layout probably hides everything behind one <Suspense>.`);
  } else {
    console.log(`PASS  ${label}: static shell contains the app frame`);
  }
}

if (checked === 0 && failures.length === 0) failures.push("no signed-in pages were found to check");
if (failures.length) {
  for (const f of failures) console.error(`FAIL  ${f}`);
  process.exit(1);
}
