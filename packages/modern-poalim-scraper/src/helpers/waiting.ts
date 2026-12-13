// From: https://github.com/eshaham/israeli-bank-scrapers/blob/master/src/helpers/waiting.ts

class TimeoutError extends Error {}

/**
 * Wait until a promise resolves with a truthy value or reject after a timeout.
 *
 * `asyncTest` runs at once and then every `interval` ms until it returns a truthy value (which
 * resolves), throws or rejects (which rejects with that error), or `timeout` ms have passed (which
 * rejects with a `TimeoutError` carrying `description`). Whichever happens first stops everything:
 * the timeout timer is cleared on success, and no further poll starts after a timeout or a failure.
 */
export function waitUntil<T>(
  asyncTest: () => Promise<T>,
  description = '',
  timeout = 10_000,
  interval = 100,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let pollTimer: ReturnType<typeof setTimeout> | undefined;

    function settle() {
      settled = true;
      clearTimeout(timeoutTimer);
      clearTimeout(pollTimer);
    }

    const timeoutTimer = setTimeout(() => {
      settle();
      reject(new TimeoutError(description));
    }, timeout);

    function poll() {
      let attempt: Promise<T>;
      try {
        // `Promise.resolve` also covers a test that returns a plain value instead of a promise.
        attempt = Promise.resolve(asyncTest());
      } catch (error) {
        attempt = Promise.reject(error);
      }
      attempt.then(
        value => {
          // The result of a poll that was in flight when the timeout hit is ignored.
          if (settled) return;
          if (value) {
            settle();
            resolve(value);
          } else {
            pollTimer = setTimeout(poll, interval);
          }
        },
        error => {
          if (settled) return;
          settle();
          reject(error);
        },
      );
    }

    poll();
  });
}
