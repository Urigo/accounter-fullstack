import { OtpCancelledError, OtpTimeoutError } from './otp-manager.js';
import { isTooManyRequests } from './too-many-requests.js';

/** Longest message of our own that is shown as written. Anything longer is not meant for people. */
const MAX_PLAIN_MESSAGE = 200;

/**
 * What a failed task says to the person running it: one plain sentence about what went wrong and
 * what to do. Browser and network failures (a Playwright timeout with its call log, a
 * `net::ERR_...`) are put in words; a short single-line message is ours, written for people, and
 * is kept; anything else gets a generic sentence. The original error goes to the developer
 * console (see `technicalDetails`).
 */
export function friendlyTaskError(error: unknown): string {
  if (error instanceof OtpTimeoutError) {
    return 'The SMS code was not entered in time, so signing in was abandoned. Run the source again and enter the code when asked.';
  }
  if (error instanceof OtpCancelledError) {
    return 'Entering the SMS code was cancelled, so signing in was abandoned.';
  }
  if (isTooManyRequests(error)) {
    return 'The website refused more requests for now (HTTP 429). Wait about 10 minutes, then run this source again.';
  }

  const message = error instanceof Error ? error.message : String(error);
  const name = error instanceof Error ? error.name : '';

  if (name === 'TimeoutError' || /\bTimeout \d+ms exceeded\b/.test(message)) {
    return "The website didn't reach the expected page in time. Try again; if it keeps happening, check this source's credentials in Config, or the site may have changed.";
  }
  if (
    /net::ERR_|\b(ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED|ETIMEDOUT)\b|fetch failed/.test(
      message,
    )
  ) {
    return "Couldn't reach the website. Check your internet connection and try again.";
  }
  if (/has been closed|browser has disconnected|Target closed/i.test(message)) {
    return 'The browser closed before the scrape finished. Try again.';
  }
  if (/login failed/i.test(message)) {
    return "Signing in didn't complete. Check this source's credentials in Config and try again.";
  }
  if (/schema validation|^Invalid .+ data for /.test(message)) {
    return "The website sent data in a format this app doesn't recognise, so it wasn't uploaded. The scraper probably needs an update.";
  }
  if (message && !message.includes('\n') && message.length <= MAX_PLAIN_MESSAGE) {
    return message;
  }
  return 'Something went wrong during this scrape.';
}

/**
 * The original error in full, for the developer console: its stack (which opens with its name
 * and message, a Playwright call log included) or, when the stack leaves the message out or there
 * is none, the message and then the stack.
 */
export function technicalDetails(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }
  const { message, stack } = error;
  if (stack?.includes(message)) {
    return stack;
  }
  return [message, stack].filter(Boolean).join('\n');
}
