import { readFileSync } from "node:fs";
import { SERVER_LOG } from "./env";

/** A page can work and still make the server log errors. That is a fault too: fail the run and show them. */
export default function globalTeardown() {
  const errors = readFileSync(SERVER_LOG, "utf8")
    .split("\n")
    .filter((line) => /^\s*(⨯ )?([A-Za-z]*Error:)|"level":"(error|fatal)"/.test(line));
  if (errors.length) throw new Error(`The server logged ${errors.length} error(s), see ${SERVER_LOG}:\n${[...new Set(errors)].slice(0, 10).join("\n").slice(0, 2000)}`);
}
