import { describe, expect, it } from "vitest";
import { checkFile, MAX_FILE_BYTES } from "@/features/attachments/server/rules";

const bytes = new Uint8Array([1, 2, 3]);

describe("checkFile", () => {
  it("accepts the allowed types and decides the content type from the name, never from the client", () => {
    expect(checkFile("report.PDF", bytes)).toEqual({ name: "report.PDF", mime: "application/pdf" });
    for (const ext of ["png", "jpg", "jpeg", "gif", "webp", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "csv", "zip"]) expect(checkFile(`a.${ext}`, bytes).mime).toContain("/");
  });

  it("keeps only the file name, not a path", () => {
    expect(checkFile("../../etc/notes.txt", bytes).name).toBe("notes.txt");
    expect(checkFile("C:\\Users\\x\\notes.txt", bytes).name).toBe("notes.txt");
  });

  it("refuses programs, web pages and unknown types", () => {
    for (const name of ["a.exe", "a.dll", "a.js", "a.html", "a.svg", "a.sh", "noextension", "a.pdf.exe", "a."]) {
      expect(() => checkFile(name, bytes), name).toThrow(expect.objectContaining({ code: "UNSUPPORTED_TYPE" }));
    }
  });

  it("refuses a Windows program that was renamed", () => {
    expect(() => checkFile("photo.jpg", new Uint8Array([0x4d, 0x5a, 0x90, 0]))).toThrow(expect.objectContaining({ code: "UNSUPPORTED_TYPE" }));
  });

  it("refuses bad names, empty files and files over 25 MB", () => {
    for (const name of ["", "   ", "a\u0000.txt", "a\n.txt", "gpj\u202Etxt.txt", `${"x".repeat(201)}.txt`]) {
      expect(() => checkFile(name, bytes), JSON.stringify(name)).toThrow(expect.objectContaining({ code: "VALIDATION" }));
    }
    expect(() => checkFile("a.txt", new Uint8Array(0))).toThrow(expect.objectContaining({ code: "VALIDATION" }));
    expect(MAX_FILE_BYTES).toBe(25 * 1024 * 1024);
    expect(() => checkFile("a.txt", new Uint8Array(MAX_FILE_BYTES + 1))).toThrow(expect.objectContaining({ code: "PAYLOAD_TOO_LARGE" }));
    expect(checkFile("a.txt", new Uint8Array(MAX_FILE_BYTES)).mime).toBe("text/plain");
  });
});
