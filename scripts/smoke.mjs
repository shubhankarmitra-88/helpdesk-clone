#!/usr/bin/env node
// Smoke test for the BUILT app. Run `npm run build` first, then `npm run smoke`.
//
// Why it exists: some bugs only show when a request reaches the running app. Example: a proxy.ts that
// exports a Promise builds fine, then answers every request with 500. Lint, types, unit tests and
// `next build` all pass in that case. This script starts `next start` and asks real questions.
//
// Needs a reachable DATABASE_URL (CI has a Postgres service; locally use `npm run db:up`).
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";

const PORT = Number(process.env.SMOKE_PORT ?? 3999);
const BASE = `http://localhost:${PORT}`;
const nextBin = createRequire(import.meta.url).resolve("next/dist/bin/next");

const failures = [];
const record = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  -> ${detail}`}`);
  if (!ok) failures.push(name);
};

async function ping() {
  try {
    return await fetch(`${BASE}/api/health`, { redirect: "manual", signal: AbortSignal.timeout(2000) });
  } catch {
    return null;
  }
}

async function startServer(extraEnv) {
  if (await ping()) throw new Error(`Port ${PORT} is already in use. Set SMOKE_PORT to a free port.`);
  const secret = randomBytes(36).toString("base64");
  const env = {
    ...process.env,
    // Empty strings win over .env.local (Next does not overwrite variables that are already set).
    ENABLE_DEMO_LOGIN: "",
    AUTH_GOOGLE_ID: "",
    AUTH_GOOGLE_SECRET: "",
    AUTH_SECRET: secret,
    AUTH_URL: BASE,
    STORAGE_DIR: ".data/smoke-uploads",
    ...extraEnv,
  };
  const child = spawn(process.execPath, [nextBin, "start", "-p", String(PORT)], { env, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  const exited = new Promise((resolve) => child.on("exit", resolve));

  for (let i = 0; i < 60; i++) {
    if (child.exitCode !== null) throw new Error(`next start exited early:\n${log.slice(-1500)}`);
    if (await ping()) return { child, exited, secret, getLog: () => log };
    await new Promise((r) => setTimeout(r, 500));
  }
  child.kill("SIGTERM");
  throw new Error(`Server did not answer within 30 s:\n${log.slice(-1500)}`);
}

async function stop(server) {
  server.child.kill("SIGTERM");
  await Promise.race([server.exited, new Promise((r) => setTimeout(r, 5000))]);
  // Twelve-factor IX: a process stops when asked. exitCode or signalCode is set once it has ended.
  const stopped = server.child.exitCode !== null || server.child.signalCode !== null;
  record("the server stops within 5 s of SIGTERM", stopped, "still running");
  if (!stopped) server.child.kill("SIGKILL");
}

const get = (path, init) => fetch(`${BASE}${path}`, { redirect: "manual", signal: AbortSignal.timeout(15000), ...init });

async function phaseProduction() {
  console.log("\n# Production build, demo login OFF");
  const server = await startServer({});
  try {
    let res = await get("/login");
    let body = await res.text();
    record("GET /login is 200", res.status === 200, `status ${res.status}`);
    record("login page has the Google button", body.includes("Continue with Google"));
    record("login page has NO demo login form", !body.includes("Demo login"));

    res = await get("/");
    record("GET / signed out redirects (307) to /login", res.status === 307 && (res.headers.get("location") ?? "").endsWith("/login"), `status ${res.status}, location ${res.headers.get("location")}`);

    res = await get("/design");
    record("GET /design signed out redirects to /login with callbackUrl", res.status === 307 && (res.headers.get("location") ?? "").includes("/login?callbackUrl=%2Fdesign"), `status ${res.status}, location ${res.headers.get("location")}`);

    res = await get("/api/tickets");
    const json = await res.json().catch(() => null);
    record("GET /api/tickets signed out is 401 JSON, not a redirect", res.status === 401 && json?.error?.code === "UNAUTHENTICATED", `status ${res.status}`);
    record(
      "the proxy's 401 uses the shared error shape (requestId in body and x-request-id header, and they match)",
      typeof json?.error?.requestId === "string" && json.error.requestId === res.headers.get("x-request-id"),
      `body requestId ${json?.error?.requestId}, header ${res.headers.get("x-request-id")}`,
    );

    res = await get("/api/me");
    const me = await res.json().catch(() => null);
    record("GET /api/me signed out is 401 JSON", res.status === 401 && me?.error?.code === "UNAUTHENTICATED", `status ${res.status}`);

    res = await get("/api/health");
    const health = await res.json().catch(() => null);
    record("GET /api/health is 200 and the database is up", res.status === 200 && health?.status === "ok", `status ${res.status} ${JSON.stringify(health)}`);
    record("API responses carry an x-request-id", Boolean(res.headers.get("x-request-id")));

    res = await get("/api/auth/csrf");
    const csrf = await res.json().catch(() => null);
    record("Auth.js answers (config is valid in production)", res.status === 200 && typeof csrf?.csrfToken === "string", `status ${res.status}`);

    res = await get("/api/auth/callback/demo", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "email=rita.requester%40helpdesk.test&csrfToken=x" });
    const session = await (await get("/api/auth/session")).json().catch(() => "unreadable");
    record("demo sign-in does not create a session in production", session === null, `session ${JSON.stringify(session)}`);

    record("server log does not contain the session secret", !server.getLog().includes(server.secret));
  } finally {
    await stop(server);
  }
}

async function phaseDemoRefused() {
  console.log("\n# Production build with ENABLE_DEMO_LOGIN=yes (must refuse to serve)");
  const server = await startServer({ ENABLE_DEMO_LOGIN: "yes" });
  try {
    const res = await get("/login");
    record("GET /login is 500 (not served)", res.status === 500, `status ${res.status}`);
    await new Promise((r) => setTimeout(r, 300));
    record("log names ENABLE_DEMO_LOGIN as the reason", server.getLog().includes("ENABLE_DEMO_LOGIN: must not be set when NODE_ENV=production"));
    record("server log does not contain the session secret", !server.getLog().includes(server.secret));
  } finally {
    await stop(server);
  }
}

// The worker is a second process that no unit test starts. Without a mail key it must load, explain, and exit.
function phaseWorker() {
  console.log("\n# Worker without a mail key");
  const run = spawnSync("npm", ["run", "worker"], { env: { ...process.env, MAILEROO_API_KEY: "", MAIL_FROM: "" }, encoding: "utf8", timeout: 30_000 });
  const output = `${run.stdout}${run.stderr}`;
  record("the worker starts and says that email is not set up", run.status === 1 && output.includes("Email is not set up"), `exit ${run.status}: ${output.slice(-600)}`);
}

try {
  phaseWorker();
  await phaseProduction();
  await phaseDemoRefused();
} catch (error) {
  console.error(`\nSmoke test could not run: ${error instanceof Error ? error.message : error}`);
  process.exit(2);
}

if (failures.length) {
  console.error(`\n${failures.length} smoke check(s) failed:\n - ${failures.join("\n - ")}`);
  process.exit(1);
}
console.log("\nAll smoke checks passed.");
