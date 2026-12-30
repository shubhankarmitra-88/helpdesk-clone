/** Sends one file to the API. No React here, so it is tested directly. */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // the server checks the same limit (server/rules.ts)

export const fileSize = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/** Null when the file is stored, or a message for the person. */
export async function uploadFile(code: string, file: File, fetcher: Fetcher = (url, init) => fetch(url, init)): Promise<string | null> {
  if (file.size > MAX_UPLOAD_BYTES) return `${file.name}: the file is larger than 25 MB.`;
  const failed = `${file.name} was not uploaded. Check your connection and try again.`;
  try {
    const response = await fetcher(`/api/tickets/${encodeURIComponent(code)}/attachments?name=${encodeURIComponent(file.name)}`, {
      method: "POST",
      headers: { "content-type": "application/octet-stream" },
      body: file,
    });
    if (response.ok) return null;
    const { error } = (await response.json()) as { error?: { message?: unknown } };
    return typeof error?.message === "string" ? `${file.name}: ${error.message}` : failed;
  } catch {
    return failed;
  }
}
