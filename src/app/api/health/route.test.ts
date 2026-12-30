import { beforeEach, describe, expect, it, vi } from "vitest";

const queryRaw = vi.fn();
vi.mock("@/shared/server/db", () => ({ getDb: () => ({ $queryRaw: queryRaw }) }));
const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ child: () => log }) }));

const { GET } = await import("@/app/api/health/route");
const call = () => GET(new Request("http://localhost/api/health"), undefined);

beforeEach(() => {
  queryRaw.mockClear();
  log.warn.mockClear();
});

describe("GET /api/health", () => {
  it("returns 200 when the database answers", async () => {
    queryRaw.mockResolvedValue([{ "?column?": 1 }]);
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok", db: "up" });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-request-id")).toBeTruthy();
  });

  it("returns 503 when the database is down, without leaking the error", async () => {
    queryRaw.mockImplementation(async () => {
      throw new Error("connect ECONNREFUSED 10.0.0.5:5432");
    });
    const res = await call();
    expect(res.status).toBe(503);
    const text = JSON.stringify(await res.json());
    expect(text).toContain("unavailable");
    expect(text).not.toContain("ECONNREFUSED");
  });

  it("logs why the database check failed", async () => {
    const failure = new Error("connect ECONNREFUSED 10.0.0.5:5432");
    queryRaw.mockImplementation(async () => {
      throw failure;
    });
    await call();
    expect(log.warn).toHaveBeenCalledWith({ err: failure }, "health check: database unreachable");
  });

  it("does not log a warning when the database is up", async () => {
    queryRaw.mockResolvedValue([]);
    await call();
    expect(log.warn).not.toHaveBeenCalled();
  });
});
