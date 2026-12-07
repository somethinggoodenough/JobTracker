/**
 * An expected failure with an HTTP-style status (400 invalid, 404 missing, 409 conflict,
 * 429 rate limited…). Services throw it; route handlers turn it into a response.
 */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    /** Extra JSON fields returned next to `error`. */
    public readonly body: Record<string, unknown> = {},
    public readonly headers: Record<string, string> = {},
  ) {
    super(message);
    this.name = "AppError";
  }
}
