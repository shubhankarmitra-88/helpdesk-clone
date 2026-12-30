import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/shared/server/errors";

const lines: unknown[] = [];
const log = (...a: unknown[]) => void lines.push(a);
vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ child: () => ({ info: log, warn: log, error: log }) }) }));
vi.mock("@/shared/server/db", () => ({ getDb: () => ({ marker: "db" }) }));
const approveByLink = vi.fn();
vi.mock("@/features/approvals/server/links", () => ({ approveByLink: (...a: unknown[]) => approveByLink(...a) }));
const { POST } = await import("@/app/api/email-approval/route");

const TOKEN = "t".repeat(43);
const post = (body: unknown, type = "application/json") => POST(new Request("http://localhost/api/email-approval", { method: "POST", headers: { "content-type": type }, body: JSON.stringify(body) }), {});

beforeEach(() => {
  lines.length = 0;
  approveByLink.mockReset().mockResolvedValue({ code: "TN-000001" });
});

describe("POST /api/email-approval (no sign-in: the token is the proof)", () => {
  it("approves with the token from the body, and keeps the token out of the log", async () => {
    const response = await post({ token: TOKEN, expectedVersion: 3 });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ code: "TN-000001" });
    expect(approveByLink).toHaveBeenCalledWith({ marker: "db" }, TOKEN, { expectedVersion: 3 });
    expect(JSON.stringify(lines)).not.toContain(TOKEN);
  });
  it("answers 410 for a used or old link", async () => {
    approveByLink.mockRejectedValue(new AppError("GONE", "This link no longer works."));
    expect((await post({ token: TOKEN })).status).toBe(410);
  });
  it("refuses other fields, a wrong version and a form post", async () => {
    for (const body of [{}, { token: 1 }, { token: TOKEN, expectedVersion: "1" }, { token: TOKEN, reason: "x" }]) expect((await post(body)).status).toBe(400);
    expect((await post({ token: TOKEN }, "text/plain")).status).toBe(415);
    expect(approveByLink).not.toHaveBeenCalled();
  });
});
