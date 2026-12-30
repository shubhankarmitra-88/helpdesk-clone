import { describe, expect, it, vi } from "vitest";
import { fileSize, uploadFile } from "@/features/attachments/lib/upload";

const file = new File(["hi"], "a b&c.txt", { type: "text/plain" });

describe("uploadFile", () => {
  it("sends the file as raw bytes with its name in the address", async () => {
    const fetcher = vi.fn(async () => new Response("{}", { status: 201 }));
    expect(await uploadFile("TN-000001", file, fetcher)).toBeNull();
    expect(fetcher).toHaveBeenCalledWith("/api/tickets/TN-000001/attachments?name=a%20b%26c.txt", { method: "POST", headers: { "content-type": "application/octet-stream" }, body: file });
  });

  it("gives the message of the server, or a general one", async () => {
    expect(await uploadFile("TN-000001", file, async () => Response.json({ error: { message: "Too big." } }, { status: 413 }))).toBe("a b&c.txt: Too big.");
    expect(await uploadFile("TN-000001", file, async () => new Response("oops", { status: 502 }))).toMatch(/was not uploaded/);
    expect(await uploadFile("TN-000001", file, async () => { throw new Error("offline"); })).toMatch(/was not uploaded/);
  });

  it("does not send a file over 25 MB at all", async () => {
    const fetcher = vi.fn();
    const big = { name: "big.zip", size: 25 * 1024 * 1024 + 1 } as File;
    expect(await uploadFile("TN-000001", big, fetcher)).toContain("25 MB");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("shows sizes in plain units", () => {
    expect([fileSize(5), fileSize(2048), fileSize(3 * 1024 * 1024)]).toEqual(["5 B", "2 KB", "3.0 MB"]);
  });
});
