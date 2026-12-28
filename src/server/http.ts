import { ZodError } from "zod";
import { AppError, toErrorBody, type FieldErrors } from "@/server/errors";
import { getLogger } from "@/server/log";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/server/request-id";

export { resolveRequestId };

export function json(data: unknown, init?: ResponseInit): Response {
  return Response.json(data, init);
}

function zodFields(error: ZodError): FieldErrors {
  const fields: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.length ? issue.path.join(".") : "_";
    (fields[key] ??= []).push(issue.message);
  }
  return fields;
}

function normalize(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof ZodError) {
    return new AppError("VALIDATION", "Some fields are not valid.", { fields: zodFields(error), cause: error });
  }
  return new AppError("INTERNAL", "Unhandled error", { cause: error });
}

/**
 * Wraps a route handler: adds a request ID, writes one log line per request,
 * and turns every thrown error into the shared error shape.
 * Only the path is logged (no query string, no body, no headers).
 */
export function handle<C = unknown>(fn: (request: Request, context: C, requestId: string) => Promise<Response>) {
  return async (request: Request, context: C): Promise<Response> => {
    const started = performance.now();
    const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));
    const log = getLogger().child({ requestId });
    const { pathname } = new URL(request.url);

    let response: Response;
    try {
      response = await fn(request, context, requestId);
    } catch (thrown) {
      const error = normalize(thrown);
      response = Response.json(toErrorBody(error, requestId), { status: error.status });
      if (error.status >= 500) {
        log.error({ err: error.cause ?? error, code: error.code }, "request failed");
      } else {
        log.warn({ code: error.code }, "request rejected");
      }
    }

    response.headers.set(REQUEST_ID_HEADER, requestId);
    log.info(
      { method: request.method, path: pathname, status: response.status, durationMs: Math.round(performance.now() - started) },
      "request",
    );
    return response;
  };
}
