import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { createLogger } from "@/shared/server/log";

function capture() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, done) {
      lines.push(chunk.toString());
      done();
    },
  });
  return { stream, lines, last: () => JSON.parse(lines[lines.length - 1]) as Record<string, unknown> };
}

describe("createLogger", () => {
  it("writes JSON with level name, ISO time and the service name", () => {
    const out = capture();
    createLogger("info", out.stream).info({ requestId: "abc" }, "hello");
    const line = out.last();
    expect(line).toMatchObject({ level: "info", service: "helpdesk", requestId: "abc", msg: "hello" });
    expect(String(line.time)).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("puts the release on every line, when there is one", () => {
    const out = capture();
    createLogger("info", out.stream, "v42").info("hello");
    expect(out.last()).toMatchObject({ release: "v42" });
    createLogger("info", out.stream).info("hello");
    expect(out.last()).not.toHaveProperty("release");
  });

  it("respects the level", () => {
    const out = capture();
    const log = createLogger("warn", out.stream);
    log.info("quiet");
    log.warn("loud");
    expect(out.lines).toHaveLength(1);
  });

  it.each([
    ["password", { password: "hunter2" }],
    ["token", { token: "tok-123" }],
    ["nested token", { user: { token: "tok-123" } }],
    ["authorization header", { headers: { authorization: "Bearer abc.def" } }],
    ["cookie header", { req: { headers: { cookie: "session=s3cr3t" } } }],
  ])("redacts %s", (_name, payload) => {
    const out = capture();
    createLogger("info", out.stream).info(payload, "x");
    const text = out.lines.join("");
    expect(text).toContain("[redacted]");
    for (const secret of ["hunter2", "tok-123", "Bearer abc.def", "s3cr3t"]) expect(text).not.toContain(secret);
  });
});
