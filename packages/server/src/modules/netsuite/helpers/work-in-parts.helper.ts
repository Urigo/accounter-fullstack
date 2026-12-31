/** As many requests as Accounter sends to one NetSuite account at a time */
const AT_ONCE = 2;
/** How long one request of a user starts new work for */
const START_FOR_MS = 25_000;

/**
 * Does `work` for each item, two at a time unless `atOnce` says otherwise, and starts no new one
 * after 25 seconds. NetSuite takes 5 to 15 seconds to write a record, and what stands between the
 * server and the browser gives up on a request after a minute or two. Whatever is left keeps waiting
 * for the next request, so the caller says what that is.
 */
export async function workInParts<T>(
  items: readonly T[],
  work: (item: T) => Promise<void>,
  atOnce = AT_ONCE,
): Promise<void> {
  const startUntil = Date.now() + START_FOR_MS;
  const queue = items.values();
  await Promise.all(
    Array.from({ length: atOnce }, async () => {
      for (const item of queue) {
        await work(item);
        if (Date.now() >= startUntil) {
          return;
        }
      }
    }),
  );
}
