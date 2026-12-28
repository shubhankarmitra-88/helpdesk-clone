/** Stable, client-visible error codes. Statuses follow docs/engineering/TECH_DESIGN.md §5. */
const STATUS = {
  VALIDATION: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  INVALID_STATE: 409,
  VERSION_CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_TYPE: 415,
  RATE_LIMITED: 429,
  NUDGE_NOT_AVAILABLE: 429,
  INTERNAL: 500,
  UNAVAILABLE: 503,
} as const;

export type ErrorCode = keyof typeof STATUS;

export function statusFor(code: ErrorCode): number {
  return STATUS[code];
}

export type FieldErrors = Record<string, string[]>;

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly fields?: FieldErrors;

  constructor(code: ErrorCode, message: string, options?: { fields?: FieldErrors; cause?: unknown }) {
    super(message, { cause: options?.cause });
    this.name = "AppError";
    this.code = code;
    this.status = STATUS[code];
    this.fields = options?.fields;
  }
}

/** The one JSON error shape every API route returns. */
export type ErrorBody = {
  error: { code: ErrorCode; message: string; fields?: FieldErrors; requestId: string };
};

export const INTERNAL_MESSAGE = "Something went wrong. Quote the request ID if you contact support.";

export function toErrorBody(error: AppError, requestId: string): ErrorBody {
  // Never expose the text of a server fault. Every other message is written by us for the client.
  const message = error.code === "INTERNAL" ? INTERNAL_MESSAGE : error.message;
  return { error: { code: error.code, message, ...(error.fields ? { fields: error.fields } : {}), requestId } };
}
