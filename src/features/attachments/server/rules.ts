import { AppError } from "@/shared/server/errors";

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_FILES_PER_TICKET = 10;
const MAX_NAME = 200;

// The list of what is allowed. Programs (.exe, .dll), scripts and web pages (also .svg) are not on it (PRD 12).
const TYPES = new Map([
  ["pdf", "application/pdf"],
  ["png", "image/png"],
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["gif", "image/gif"],
  ["webp", "image/webp"],
  ["doc", "application/msword"],
  ["docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ["xls", "application/vnd.ms-excel"],
  ["xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  ["ppt", "application/vnd.ms-powerpoint"],
  ["pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  ["txt", "text/plain"],
  ["csv", "text/csv"],
  ["zip", "application/zip"],
]);

export const ALLOWED_EXTENSIONS = [...TYPES.keys()];

// Control characters, and the marks that turn the reading order around ("gpj.exe" can look like "exe.jpg").
const BAD_NAME = /[\p{Cc}\u202A-\u202E\u2066-\u2069]/u;

/** The clean name and the content type of a file, or an error. The content type never comes from the client. */
export function checkFile(rawName: string, bytes: Uint8Array): { name: string; mime: string } {
  const name = rawName.split(/[\\/]/).pop()!.trim();
  if (name === "" || name.length > MAX_NAME || BAD_NAME.test(name)) throw new AppError("VALIDATION", `The file name must be 1 to ${MAX_NAME} ordinary characters.`);
  if (bytes.length === 0) throw new AppError("VALIDATION", "The file is empty.");
  if (bytes.length > MAX_FILE_BYTES) throw new AppError("PAYLOAD_TOO_LARGE", "The file is larger than 25 MB.");
  const dot = name.lastIndexOf(".");
  const mime = dot > 0 ? TYPES.get(name.slice(dot + 1).toLowerCase()) : undefined;
  // "MZ" starts a Windows program, whatever its name says.
  if (!mime || (bytes[0] === 0x4d && bytes[1] === 0x5a)) throw new AppError("UNSUPPORTED_TYPE", "This type of file is not allowed.");
  return { name, mime };
}
