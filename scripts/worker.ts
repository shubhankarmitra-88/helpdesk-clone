// Sends the emails that are due. A process of its own: `npm run worker`. A request never waits for the mail service.
for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(file);
  } catch {
    // file missing: fine
  }
}

// tsx runs this file as CommonJS, which has no top-level await: hence main().
async function main() {
  const { getEnv } = await import("@/shared/server/env");
  const { getDb } = await import("@/shared/server/db");
  const { getLogger } = await import("@/shared/server/log");
  const { createMaileroo } = await import("@/shared/server/mail");
  const { sendDueEmails } = await import("@/features/notifications/server/outbox");

  const env = getEnv();
  const log = getLogger();
  if (!env.MAILEROO_API_KEY || !env.MAIL_FROM) {
    log.error("Email is not set up: set MAILEROO_API_KEY and MAIL_FROM (see .env.example)");
    process.exit(1);
  }
  const mailer = createMaileroo(env.MAILEROO_API_KEY, env.MAIL_FROM);
  const appUrl = env.APP_URL ?? env.AUTH_URL ?? "http://localhost:3000";

  let stopping = false;
  let wake = () => {};
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.on(signal, () => {
      stopping = true;
      wake();
    });
  }

  log.info("worker started");
  while (!stopping) {
    try {
      const result = await sendDueEmails(getDb(), mailer, { appUrl });
      if (result.sent || result.failed || result.skipped) log.info(result, "emails");
    } catch (error) {
      log.error({ err: error }, "worker round failed");
    }
    if (stopping) break;
    await new Promise<void>((done) => {
      const timer = setTimeout(done, 10_000);
      wake = () => {
        clearTimeout(timer);
        done();
      };
    });
  }
  await getDb().$disconnect();
  log.info("worker stopped");
}

void main();
