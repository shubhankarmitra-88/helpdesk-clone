import pino, { type DestinationStream, type Logger } from "pino";
import { getEnv } from "@/shared/server/env";

/** Values under these keys are replaced before a line is written. Ticket text is never logged at all. */
export const REDACT_PATHS = [
  "password",
  "token",
  "secret",
  "authorization",
  "cookie",
  "*.password",
  "*.token",
  "*.secret",
  "*.authorization",
  "*.cookie",
  "headers.authorization",
  "headers.cookie",
  "req.headers.authorization",
  "req.headers.cookie",
];

export function createLogger(level: string, destination?: DestinationStream, release?: string): Logger {
  return pino(
    {
      level,
      base: { service: "helpdesk", ...(release ? { release } : {}) },
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: { level: (label) => ({ level: label }) },
      redact: { paths: REDACT_PATHS, censor: "[redacted]" },
    },
    destination,
  );
}

let root: Logger | undefined;

/** Lazy, so importing this file never reads the environment. */
export function getLogger(): Logger {
  root ??= createLogger(getEnv().LOG_LEVEL, undefined, getEnv().RELEASE);
  return root;
}
