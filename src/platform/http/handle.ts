import { AppError } from "@/shared/lib/errors";

export const NO_STORE = { "Cache-Control": "no-store" } as const;

type Fallback = { status: number; message: string; headers?: Record<string, string> };

/**
 * Run a route body: a returned Response passes through, AppError becomes
 * `{ ...body, error }` with its status, and anything else becomes
 * `{ error: message }` with the route's fallback status.
 */
export async function handle(fn: () => Promise<Response>, fallback: Fallback): Promise<Response> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof AppError) {
      return Response.json({ ...error.body, error: error.message }, { status: error.status, headers: { ...fallback.headers, ...error.headers } });
    }
    return Response.json({ error: error instanceof Error ? error.message : fallback.message },
      { status: fallback.status, headers: fallback.headers });
  }
}
