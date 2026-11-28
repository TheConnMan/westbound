import type { Json } from "../domain/ports";

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

export function json(value: unknown, status = 200): Response {
  return Response.json(value, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

export async function handle(action: () => Promise<Response>): Promise<Response> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof ApiError) return json({ code: error.code, error: error.message }, error.status);
    console.error("Westbound request failed", error instanceof Error ? error.name : "unknown error");
    return json({ code: "internal_error", error: "Unexpected server error" }, 500);
  }
}

export function notFound(): never {
  throw new ApiError(404, "not_found", "Not found");
}

export function badRequest(message: string): never {
  throw new ApiError(400, "invalid_request", message);
}

export function assertSameOrigin(request: Request, publicOrigin: string): void {
  const origin = request.headers.get("Origin");
  if ((origin !== null && origin !== new URL(publicOrigin).origin) || request.headers.get("Sec-Fetch-Site") === "cross-site") {
    throw new ApiError(403, "cross_site", "Cross-site request rejected");
  }
}

export async function readBoundedBody(request: Request): Promise<ArrayBuffer | null> {
  const maxBytes = 16_384;
  const tooLarge = () => new ApiError(413, "body_too_large", "Request is too large");
  if (Number(request.headers.get("Content-Length")) > maxBytes) throw tooLarge();
  const reader = request.body?.getReader();
  if (!reader) return null;

  const bytes = new Uint8Array(maxBytes);
  let length = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) return bytes.buffer.slice(0, length);
    if (length + value.byteLength > maxBytes) {
      await reader.cancel().catch(() => {});
      throw tooLarge();
    }
    bytes.set(value, length);
    length += value.byteLength;
  }
}

export async function readJson(request: Request): Promise<Record<string, Json>> {
  let value: Json;
  try {
    value = await request.json<Json>();
  } catch {
    badRequest("Expected a JSON object");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) badRequest("Expected a JSON object");
  return value;
}

export function cursor(value: string | null, name: string): number {
  if (value === null) return 0;
  const number = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number)) badRequest(`Invalid ${name}`);
  return number;
}
