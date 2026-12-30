import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
vi.mock("@/shared/auth/current-user", () => ({ getCurrentUser: (...a: unknown[]) => getCurrentUser(...a) }));
vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ child: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }) }));
vi.mock("@/shared/server/db", () => ({ getDb: () => ({ marker: "db" }) }));
vi.mock("@/shared/server/storage", () => ({ getStorage: () => ({ marker: "storage" }) }));
const service = { listAttachments: vi.fn(), addAttachment: vi.fn(), readAttachment: vi.fn(), removeAttachment: vi.fn() };
vi.mock("@/features/attachments/server/service", () => ({
  listAttachments: (...a: unknown[]) => service.listAttachments(...a),
  addAttachment: (...a: unknown[]) => service.addAttachment(...a),
  readAttachment: (...a: unknown[]) => service.readAttachment(...a),
  removeAttachment: (...a: unknown[]) => service.removeAttachment(...a),
}));

const list = await import("@/app/api/tickets/[code]/attachments/route");
const one = await import("@/app/api/tickets/[code]/attachments/[id]/route");
const user = { id: "u-1", email: "r@x.test", name: "R", roles: ["REQUESTER"], groupId: null };
type Handler = (r: Request, c: never) => Promise<Response>;
const call = (handler: unknown, request: Request) => (handler as Handler)(request, { params: Promise.resolve({ code: "TN-000001", id: "f1" }) } as never);
const upload = (name: string | null, body: string, type = "application/octet-stream", headers: Record<string, string> = {}) =>
  new Request(`http://localhost/x${name === null ? "" : `?name=${encodeURIComponent(name)}`}`, { method: "POST", headers: { "content-type": type, ...headers }, body });

beforeEach(() => {
  getCurrentUser.mockReset().mockResolvedValue(user);
  for (const fn of Object.values(service)) fn.mockReset().mockResolvedValue({});
});

describe("attachment routes", () => {
  it("are 401 when signed out", async () => {
    getCurrentUser.mockResolvedValue(null);
    for (const [handler, request] of [[list.GET, new Request("http://localhost/x")], [list.POST, upload("a.txt", "x")], [one.GET, new Request("http://localhost/x")], [one.DELETE, new Request("http://localhost/x", { method: "DELETE" })]] as const) {
      expect((await call(handler, request)).status).toBe(401);
    }
    for (const fn of Object.values(service)) expect(fn).not.toHaveBeenCalled();
  });

  it("upload the raw bytes under the given name", async () => {
    expect((await call(list.POST, upload("a b.txt", "hi"))).status).toBe(201);
    const [db, storage, actor, code, file] = service.addAttachment.mock.calls[0]!;
    expect([db, storage, actor, code, file.name]).toEqual([{ marker: "db" }, { marker: "storage" }, user, "TN-000001", "a b.txt"]);
    expect(new TextDecoder().decode(file.bytes)).toBe("hi");
  });

  // A form on another site can send text/plain or multipart without asking. This type makes the browser ask first.
  it("accept application/octet-stream only", async () => {
    for (const type of ["text/plain", "multipart/form-data; boundary=x", "application/json"]) expect((await call(list.POST, upload("a.txt", "x", type))).status).toBe(415);
    expect(service.addAttachment).not.toHaveBeenCalled();
  });

  it("need a name, refuse a body that is too large, and refuse a body that arrived cut short", async () => {
    expect((await call(list.POST, upload(null, "x"))).status).toBe(400);
    expect((await call(list.POST, upload("a.txt", "x", undefined, { "content-length": String(26 * 1024 * 1024) }))).status).toBe(413);
    expect((await call(list.POST, upload("a.txt", "abc", undefined, { "content-length": "10" }))).status).toBe(400);
    expect(service.addAttachment).not.toHaveBeenCalled();
  });

  it("send a file as a download that the browser never runs or shows", async () => {
    service.readAttachment.mockResolvedValue({ name: 'né "w".pdf', mime: "application/pdf", bytes: new Uint8Array([1, 2]) });
    const response = await call(one.GET, new Request("http://localhost/x"));
    expect(Object.fromEntries(response.headers)).toMatchObject({
      "content-type": "application/pdf",
      "content-length": "2",
      "content-disposition": `attachment; filename="n_ _w_.pdf"; filename*=UTF-8''n%C3%A9%20%22w%22.pdf`,
      "x-content-type-options": "nosniff",
      "content-security-policy": "sandbox",
      "cache-control": "private, no-store",
    });
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([1, 2]);
    expect(service.readAttachment).toHaveBeenCalledWith({ marker: "db" }, { marker: "storage" }, user, "TN-000001", "f1");
  });

  it("remove a file", async () => {
    expect((await call(one.DELETE, new Request("http://localhost/x", { method: "DELETE" }))).status).toBe(200);
    expect(service.removeAttachment).toHaveBeenCalledWith({ marker: "db" }, user, "TN-000001", "f1");
  });
});
