/** Takes the next bytes, and resolves when it can take more. */
export type Sink = (chunk: Uint8Array) => Promise<void>;

/** The download was cancelled, the connection broke off, or the reader takes nothing any more. */
export class NobodyWaits extends Error {
  constructor() {
    super('Nobody waits for the rest of this answer');
  }
}

/** What a reader gets at once. Smaller than a large file, so that a slow one is seen to go on. */
const PIECE_BYTES = 1024 * 1024;

/**
 * What `write` writes, as the body of an answer.
 *
 * - It rejects when `write` fails before the first bytes, so that the answer can still say so. Later
 *   the body breaks off, and the reader gets an error instead of half a file.
 * - `write` goes on by itself until `maxWaitingBytes` are unread, and then waits for the reader.
 * - When the reader leaves, or takes nothing for `maxWaitMs`, the next write fails with `NobodyWaits`.
 *   `signal` is the request's: the Node adapter aborts it when the connection closes, but does not
 *   cancel the body while it waits for the reader itself.
 */
export async function streamOf<Result>(
  write: (sink: Sink) => Promise<Result>,
  {
    signal,
    maxWaitingBytes,
    maxWaitMs,
    onDone,
    onFailed,
  }: {
    signal: AbortSignal;
    maxWaitingBytes: number;
    maxWaitMs: number;
    onDone: (result: Result) => void;
    onFailed: (error: unknown) => void;
  },
): Promise<ReadableStream<Uint8Array>> {
  const begun = Promise.withResolvers<void>();
  let hasLeft = signal.aborted;
  let goOn = () => {};
  const leave = () => {
    hasLeft = true;
    goOn();
  };
  signal.addEventListener('abort', leave, { once: true });
  const waitForReader = async () => {
    const tooLong = setTimeout(leave, maxWaitMs);
    await new Promise<void>(resolve => {
      goOn = resolve;
    });
    clearTimeout(tooLong);
  };

  const stream = new ReadableStream<Uint8Array>(
    {
      start(controller) {
        const sink: Sink = async chunk => {
          for (let at = 0; at < chunk.length && !hasLeft; at += PIECE_BYTES) {
            controller.enqueue(chunk.subarray(at, at + PIECE_BYTES));
            begun.resolve();
            if ((controller.desiredSize ?? 0) <= 0) {
              await waitForReader();
            }
          }
          if (hasLeft) {
            throw new NobodyWaits();
          }
        };
        write(sink).then(
          result => {
            onDone(result);
            begun.resolve();
            if (!hasLeft) {
              controller.close();
            }
          },
          error => {
            onFailed(error);
            begun.reject(error);
            // Also lets go of what nobody has read. It does nothing to a stream that was cancelled.
            controller.error(error);
          },
        );
      },
      pull: () => goOn(),
      cancel: leave,
    },
    new ByteLengthQueuingStrategy({ highWaterMark: maxWaitingBytes }),
  );
  await begun.promise;
  return stream;
}
