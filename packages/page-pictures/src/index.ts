import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { finished } from 'node:stream';
import { kindOf, type Kind } from './kind.js';
import { startProcess, type Answer } from './process.js';
import { findsNames, reachable } from './reach.js';

const LARGEST_FILE = 50 * 2 ** 20;
const USUAL_DPI = 200;
const WAITING_PER_DRAWING = 10;
const RETRY_AFTER_SECONDS = 5;
const LOOK_AGAIN_MS = 10 * 60_000;

/** What the caller gets when there is no picture. CRASHED, KILLED and NOT_STARTED are for the log. */
const ERRORS: Record<string, [status: number, code: string]> = {
  NO_SUCH_PAGE: [404, 'NO_SUCH_PAGE'],
  TOO_LARGE: [413, 'TOO_LARGE'],
  KILLED: [413, 'TOO_LARGE'],
  UNKNOWN_KIND: [415, 'UNKNOWN_KIND'],
  DAMAGED: [422, 'DAMAGED'],
  CRASHED: [422, 'DAMAGED'],
  LOCKED: [422, 'LOCKED'],
  TOO_SLOW: [422, 'TOO_SLOW'],
  BUSY: [503, 'BUSY'],
  NOT_STARTED: [503, 'BUSY'],
  NOT_CLOSED_OFF: [503, 'NOT_CLOSED_OFF'],
};

/** A word in a font that the file does not bring along, which needs every part of the drawing. */
const TINY_PDF = Buffer.from(`%PDF-1.4
1 0 obj <</Type /Catalog /Pages 2 0 R>> endobj
2 0 obj <</Type /Pages /Kids [3 0 R] /Count 1>> endobj
3 0 obj <</Type /Page /Parent 2 0 R /MediaBox [0 0 99 99] /Contents 4 0 R
  /Resources <</Font <</F <</Type /Font /Subtype /Type1 /BaseFont /Helvetica>>>>>>>> endobj
4 0 obj <</Length 32>> stream
BT /F 40 Tf 9 9 Td (Hello) Tj ET
endstream endobj
trailer <</Root 1 0 R>>`);

/**
 * Starts the service. Port 0 takes any free port. While it can reach one of the addresses in
 * `mustNotReach`, it opens no files. `close` lets the drawings that run finish, and is done when no
 * process is left.
 */
export async function startPagePictures({
  port = 4010,
  drawingsAtOnce = 2,
  timeLimitMs = 20_000,
  mustNotReach = [],
}: {
  port?: number;
  drawingsAtOnce?: number;
  timeLimitMs?: number;
  mustNotReach?: string[];
} = {}): Promise<{
  port: number;
  close: () => Promise<void>;
}> {
  const server = createServer();
  server.listen(port);
  await once(server, 'listening'); // or it throws, when the port is taken

  const closing = new AbortController();
  const waiting = new Set<(hasTurn: boolean) => void>();
  let running = 0;
  let next = startProcess();

  async function lookAround() {
    if (mustNotReach.length === 0) return null;
    const [canReach, canFindNames] = await Promise.all([reachable(mustNotReach), findsNames()]);
    if (canReach.length > 0) console.log(JSON.stringify({ canReach }));
    return { canReach, canFindNames };
  }
  let surroundings = lookAround();
  /** Until this is over, what the last look found counts. */
  const lookAgain = () => {
    const found = lookAround();
    void found.then(() => (surroundings = found));
  };
  const looking = setInterval(lookAgain, LOOK_AGAIN_MS).unref();

  function takeProcess() {
    if (next.hasEnded()) next = startProcess();
    const taken = next;
    next = startProcess();
    return taken;
  }

  /** First come, first served. Answers false when too many wait, or when the signal ends the wait. */
  function takeTurn(signal: AbortSignal): boolean | Promise<boolean> {
    if (running < drawingsAtOnce) {
      running++;
      return true;
    }
    if (signal.aborted || waiting.size >= WAITING_PER_DRAWING * drawingsAtOnce) return false;
    return new Promise(resolve => {
      waiting.add(resolve);
      signal.addEventListener('abort', () => waiting.delete(resolve) && resolve(false));
    });
  }

  function endTurn() {
    const [first] = waiting;
    if (!first) {
      running--;
      return;
    }
    waiting.delete(first);
    first(true);
  }

  async function drawPage(
    request: IncomingMessage,
    response: ServerResponse,
    page: number,
    dpi: number,
  ) {
    const began = performance.now();
    const hungUp = new AbortController();
    response.once('close', () => hungUp.abort());
    const entry = { kind: null as Kind | null, bytes: 0, page };

    async function work(): Promise<Answer> {
      entry.bytes = Number(request.headers['content-length'] ?? 0);
      if (entry.bytes > LARGEST_FILE) return { outcome: 'TOO_LARGE' };
      if ((await surroundings)?.canReach.length) return { outcome: 'NOT_CLOSED_OFF' };
      // Nothing of a file is read while it waits, so those who wait take no memory.
      if (!(await takeTurn(AbortSignal.any([hungUp.signal, closing.signal])))) {
        return { outcome: 'BUSY' };
      }
      try {
        const signal = AbortSignal.any([hungUp.signal, AbortSignal.timeout(timeLimitMs)]);
        const file = await receive(request, signal, entry);
        if (typeof file === 'string') return { outcome: file };
        entry.kind = kindOf(file) ?? null;
        if (!entry.kind) return { outcome: 'UNKNOWN_KIND' };
        return await takeProcess().draw(file, { kind: entry.kind, page, dpi }, signal);
      } catch {
        return { outcome: 'NOT_STARTED' };
      } finally {
        endTurn();
      }
    }

    const { outcome, pages, picture } = await work();
    if (!hungUp.signal.aborted) {
      const count = pages === undefined ? {} : { 'x-page-count': pages };
      if (picture) send(request, response, 200, picture, count);
      else sendError(request, response, outcome, count);
    }
    console.log(
      JSON.stringify({
        ...entry,
        pages: pages ?? null,
        milliseconds: Math.round(performance.now() - began),
        outcome: hungUp.signal.aborted ? 'HUNG_UP' : outcome,
      }),
    );
  }

  // Not with the next process: what this one writes about a failure may go to the log.
  const tryDrawing = async () => {
    const signal = AbortSignal.any([closing.signal, AbortSignal.timeout(timeLimitMs)]);
    const wanted = { kind: 'pdf', page: 1, dpi: USUAL_DPI } as const;
    const { outcome } = await startProcess({ showErrors: true }).draw(TINY_PDF, wanted, signal);
    return outcome === 'DRAWN';
  };
  let canDraw: Promise<boolean> | undefined = tryDrawing();

  async function health(request: IncomingMessage, response: ServerResponse) {
    const [isDrawing, found] = await Promise.all([(canDraw ??= tryDrawing()), surroundings]);
    const isClosedOff = !found?.canReach.length;
    // The next question tries again.
    if (!isDrawing) canDraw = undefined;
    if (!isClosedOff) lookAgain();
    const status = isDrawing && isClosedOff ? 200 : 503;
    send(request, response, status, { canDraw: isDrawing, ...found });
  }

  server.on('request', (request, response) => {
    const [, page, dpi = USUAL_DPI] =
      /^\/pages\/([1-9]\d{0,8})(?:\?dpi=([5-9]\d|1\d\d|200))?$/.exec(request.url ?? '') ?? [];
    if (request.method === 'POST' && page) {
      void drawPage(request, response, Number(page), Number(dpi));
    } else if (request.method === 'GET' && request.url === '/health') {
      void health(request, response);
    } else {
      send(request, response, 404, { error: 'NOT_FOUND' });
    }
  });

  let closed: Promise<void> | undefined;
  async function close() {
    closing.abort();
    clearInterval(looking);
    await new Promise(resolve => server.close(resolve));
    await Promise.all([next.end(), canDraw]);
  }
  return {
    port: (server.address() as AddressInfo).port,
    close: () => (closed ??= close()),
  };
}

/** Reads the file, and keeps nothing more of it as soon as it is too large. */
function receive(
  request: IncomingMessage,
  signal: AbortSignal,
  entry: { bytes: number },
): Promise<Buffer | 'TOO_LARGE' | 'TOO_SLOW'> {
  entry.bytes = 0; // it was only what the client announced
  return new Promise(resolve => {
    const parts: Buffer[] = [];
    const stop = (outcome: 'TOO_LARGE' | 'TOO_SLOW') => {
      request.off('data', keep);
      resolve(outcome);
    };
    const keep = (part: Buffer) => {
      entry.bytes += part.length;
      if (entry.bytes > LARGEST_FILE) stop('TOO_LARGE');
      else parts.push(part);
    };
    request.on('data', keep);
    request.once('end', () => resolve(Buffer.concat(parts)));
    signal.addEventListener('abort', () => stop('TOO_SLOW'));
  });
}

function sendError(
  request: IncomingMessage,
  response: ServerResponse,
  outcome: string,
  headers: object,
) {
  const [status, error] = ERRORS[outcome]!;
  const retry = status === 503 ? { 'retry-after': RETRY_AFTER_SECONDS } : {};
  send(request, response, status, { error }, { ...headers, ...retry });
}

function send(
  request: IncomingMessage,
  response: ServerResponse,
  status: number,
  body: Buffer | object,
  headers?: object,
) {
  const isPicture = Buffer.isBuffer(body);
  const bytes = isPicture ? body : Buffer.from(JSON.stringify(body));
  response.writeHead(status, {
    'content-type': isPicture ? 'image/jpeg' : 'application/json',
    'content-length': bytes.length,
    // So nobody sends the next request into a connection that closes just then.
    connection: 'close',
    ...headers,
  });
  response.write(bytes);
  // Who is still sending the file sees the answer only when the connection stays open until then. What
  // comes is thrown away. Node ends a request that takes more than five minutes.
  request.resume();
  finished(request, () => response.end());
}
