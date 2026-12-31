/**
 * Whether a website refused a request because it was asked too much in a short time (HTTP 429): the
 * scraper's own errors carry the status the site answered with. It refuses the next requests too,
 * so there is no point in going on.
 */
export function isTooManyRequests(error: unknown): boolean {
  return error instanceof Error && 'status' in error && error.status === 429;
}
