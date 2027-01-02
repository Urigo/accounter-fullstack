import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { deflateSync } from 'node:zlib';
import sharp from 'sharp';
import { fixture, pdf, plain, sides, slow } from './files.js';
import { colours } from './pictures.js';
import { ask, draw, startPagePictures } from './service.js';

const RED = pdf({ content: '1 0 0 rg 0 0 600 800 re f' });
const MB = 2 ** 20;

/** Waits until something is so, and fails after five seconds. */
const until = (isSo: () => boolean) => expect.poll(isSo, { timeout: 5000 }).toBe(true);

/** The log of the services that run in this process. */
const log: Record<string, unknown>[] = [];
beforeAll(() => {
  vi.spyOn(console, 'log').mockImplementation(line => void log.push(JSON.parse(line)));
});
beforeEach(() => void log.splice(0));

describe('with the usual settings', async () => {
  const service = await startPagePictures({ port: 0 });
  afterAll(service.close);

  it('says that it can draw', async () => {
    const response = await fetch(`http://127.0.0.1:${service.port}/health`);
    expect(response.status).toBe(200);
  });

  it('counts the pages when there is no such page', async () => {
    const png = await sides().png().toBuffer();
    const answers = await Promise.all([ask(service.port, RED, 2), ask(service.port, png, 2)]);
    for (const answer of answers) {
      expect(answer).toMatchObject({ status: 404, error: 'NO_SUCH_PAGE', pages: '1' });
    }
  });

  it('draws a smaller picture when it is asked to', async () => {
    const photo = await plain(5000, 2000, 'red').png().toBuffer();
    const sizeOf = async (file: Buffer, page: string) => {
      const { width, height } = await sharp(
        (await ask(service.port, file, page)).picture,
      ).metadata();
      return `${width}x${height}`;
    };
    expect(await sizeOf(RED, '1?dpi=150')).toBe('1240x1653');
    expect(await sizeOf(RED, '1?dpi=50')).toBe('413x551');
    expect(await sizeOf(RED, '1?dpi=200')).toBe(await sizeOf(RED, '1'));
    expect(await sizeOf(photo, '1?dpi=150')).toBe('1240x496');
  });

  it('knows a kind by its first bytes only', async () => {
    const text = Buffer.from('Just a letter, which calls itself a picture.');
    const headers = { 'content-type': 'image/png' };
    for (const file of [text, Buffer.from('PK\x03\x04'), Buffer.alloc(0)]) {
      const answer = await ask(service.port, file, 1, { headers });
      expect(answer).toMatchObject({ status: 415, error: 'UNKNOWN_KIND' });
    }
    expect((await ask(service.port, RED, 1, { headers })).status).toBe(200);
  });

  it('tells damaged files of every kind', async () => {
    const noise = sharp({
      create: {
        width: 300,
        height: 300,
        channels: 3,
        background: 'white',
        noise: { type: 'gaussian', mean: 128, sigma: 30 },
      },
    });
    const noisy = await noise.png().toBuffer();
    const files = await Promise.all(
      (['jpeg', 'png', 'gif', 'webp', 'avif', 'tiff'] as const).map(kind =>
        sharp(noisy).toFormat(kind).toBuffer(),
      ),
    );
    files.push(fixture('turned.heic'), fixture('restricted.pdf'));
    for (const file of files) {
      expect((await ask(service.port, file)).status).toBe(200);
      const half = await ask(service.port, file.subarray(0, file.length / 2));
      expect(half).toMatchObject({ status: 422, error: 'DAMAGED' });
    }
  });

  it('tells a PDF that asks for a password from one that is only restricted', async () => {
    const locked = await ask(service.port, fixture('locked.pdf'));
    expect(locked).toMatchObject({ status: 422, error: 'LOCKED' });
    const { picture } = await draw(service.port, fixture('restricted.pdf'));
    expect(await colours(picture, 1, 2)).toBe('white\nred');
  });

  it('refuses more than 50 MB, whether the size is announced or not', async () => {
    const file = Buffer.alloc(51 * MB);
    const pieces = new ReadableStream({
      start(controller) {
        for (let at = 0; at < file.length; at += MB) controller.enqueue(file.subarray(at, at + MB));
        controller.close();
      },
    });
    const announced = await ask(service.port, file);
    const inPieces = await ask(service.port, file, 1, {
      body: pieces,
      duplex: 'half',
    } as RequestInit);
    for (const answer of [announced, inPieces]) {
      expect(answer).toMatchObject({ status: 413, error: 'TOO_LARGE' });
    }
    RED.copy(file);
    expect((await ask(service.port, file.subarray(0, 50 * MB))).status).toBe(200);
  });

  const hugeGif =
    'GIF89a\xff\xff\xff\xff\x80\0\0\0\0\0\0\0\0,\0\0\0\0\xff\xff\xff\xff\0\x02\x02L\x01\0;';
  it.each([
    ['a GIF of 65535×65535', Buffer.from(hugeGif, 'latin1')],
    [
      'an image of 30000×30000 in a PDF',
      pdf({
        content: '/I Do',
        resources: '/XObject << /I 5 0 R >>',
        more: [
          {
            dict: `/Subtype /Image /Width 30000 /Height 30000 /BitsPerComponent 8
                   /ColorSpace /DeviceRGB`,
            data: 'x',
          },
        ],
      }),
    ],
    [
      'a PDF page of 4 GB',
      pdf({
        page: `/Contents [${'5 0 R '.repeat(64)}]`,
        more: [{ dict: '/Filter /FlateDecode', data: deflateSync(Buffer.alloc(64 * MB, ' ')) }],
      }),
    ],
  ])('refuses %s, which is small only when packed', async (_, file) => {
    expect(file.length).toBeLessThan(MB);
    expect(await ask(service.port, file)).toMatchObject({ status: 413, error: 'TOO_LARGE' });
    expect((await ask(service.port, RED)).status).toBe(200);
  });

  it('writes one line for each request, and nothing out of the file', async () => {
    const secret = pdf({
      content: 'BT /F 40 Tf 50 50 Td (Confidential) Tj ET',
      resources: '/Font << /F << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >>',
    });
    await ask(service.port, secret);
    await ask(service.port, secret, 7);
    await ask(service.port, Buffer.from('Confidential'));
    await until(() => log.length === 3);
    const common = { bytes: secret.length, milliseconds: expect.any(Number), kind: 'pdf' };
    expect(log).toEqual([
      { ...common, page: 1, pages: 1, outcome: 'DRAWN' },
      { ...common, page: 7, pages: 1, outcome: 'NO_SUCH_PAGE' },
      { ...common, page: 1, pages: null, outcome: 'UNKNOWN_KIND', kind: null, bytes: 12 },
    ]);
  });

  it.each([
    '/',
    '/pages/0',
    '/pages/1/',
    '/pages/-1',
    '/pages/one',
    '/pages/1?dpi=49',
    '/pages/1?dpi=201',
    '/pages/1?dpi=1000',
    '/pages/1?size=small',
  ])('has nothing at %s', async path => {
    const response = await fetch(`http://127.0.0.1:${service.port}${path}`, { method: 'POST' });
    expect(response.status).toBe(404);
  });
});

describe('with one drawing at once', async () => {
  const service = await startPagePictures({ port: 0, drawingsAtOnce: 1, timeLimitMs: 4000 });
  afterAll(service.close);

  it('ends what takes too long', async () => {
    const began = performance.now();
    expect(await ask(service.port, slow())).toMatchObject({ status: 422, error: 'TOO_SLOW' });
    expect(performance.now() - began).toBeLessThan(6000);
    expect((await ask(service.port, RED)).status).toBe(200);
  });

  it('does not wait for a client that stops sending', async () => {
    const body = new ReadableStream({ start: controller => controller.enqueue(RED) });
    const answer = await ask(service.port, RED, 1, { body, duplex: 'half' } as RequestInit);
    expect(answer).toMatchObject({ status: 422, error: 'TOO_SLOW' });
  });

  it('ends the drawing of a client that hangs up', async () => {
    const hangUp = new AbortController();
    const answer = ask(service.port, slow(), 1, { signal: hangUp.signal });
    setTimeout(() => hangUp.abort(), 500);
    await expect(answer).rejects.toThrow('aborted');
    const began = performance.now();
    expect((await ask(service.port, RED)).status).toBe(200);
    expect(performance.now() - began).toBeLessThan(2000); // the time limit would be 3.5 s away
    expect(log.map(({ outcome }) => outcome)).toEqual(['HUNG_UP', 'DRAWN']);
  });

  it('lets ten wait, in their order, and no more', async () => {
    const hangUp = new AbortController();
    const first = ask(service.port, slow(), 1, { signal: hangUp.signal }).catch(() => {});
    const order: number[] = [];
    const wait = async (index: number, signal?: AbortSignal) => {
      await new Promise(resolve => setTimeout(resolve, 50 * index));
      const { status } = await ask(service.port, RED, 1, { signal });
      order.push(index);
      return status;
    };
    const giveUp = new AbortController();
    const last = wait(10, giveUp.signal).catch(() => 'hung up');
    const waiting = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(index => wait(index));
    await new Promise(resolve => setTimeout(resolve, 700));

    const busy = await ask(service.port, RED);
    expect(busy).toMatchObject({ status: 503, error: 'BUSY' });
    expect(Number(busy.headers.get('retry-after'))).toBeGreaterThan(0);
    // A file that says itself that it is too large need not wait to hear so.
    expect((await ask(service.port, Buffer.alloc(51 * MB))).status).toBe(413);

    giveUp.abort();
    expect(await last).toBe('hung up');
    waiting.push(wait(11)); // has its place now
    await new Promise(resolve => setTimeout(resolve, 700));
    expect(order).toEqual([]);
    hangUp.abort();
    await first;
    expect(await Promise.all(waiting)).toEqual(Array(10).fill(200));
    expect(order).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 11]);
  });
});

describe('with addresses that it must not reach', () => {
  /** An address for examples in manuals. Nobody has it, and nobody answers there. */
  const NOBODY = '192.0.2.1:9';
  const healthOf = async (port: number) => {
    const response = await fetch(`http://127.0.0.1:${port}/health`);
    return { status: response.status, ...((await response.json()) as object) };
  };
  async function listen() {
    const listener = createServer().listen(0, '127.0.0.1');
    await once(listener, 'listening');
    onTestFinished(() => void listener.close());
    return `127.0.0.1:${(listener.address() as AddressInfo).port}`;
  }
  async function start(mustNotReach: string[]) {
    const { port, close } = await startPagePictures({ port: 0, mustNotReach });
    onTestFinished(close);
    return port;
  }

  it('draws when it reaches none of them', { timeout: 15_000 }, async () => {
    const port = await start([NOBODY]);
    expect(await ask(port, RED)).toMatchObject({ status: 200 });
    expect(await healthOf(port)).toEqual({
      status: 200,
      canDraw: true,
      canReach: [],
      canFindNames: expect.any(Boolean),
    });
  });

  it('opens no file when it reaches one', { timeout: 15_000 }, async () => {
    const somebody = await listen();
    const port = await start([NOBODY, somebody]);
    expect(await ask(port, RED)).toMatchObject({ status: 503, error: 'NOT_CLOSED_OFF' });
    expect(await healthOf(port)).toMatchObject({
      status: 503,
      canDraw: true,
      canReach: [somebody],
    });
    expect(log).toContainEqual({ canReach: [somebody] });
  });

  it('takes a refusal for an answer too', { timeout: 15_000 }, async () => {
    const listener = createServer().listen(0, '127.0.0.1');
    await once(listener, 'listening');
    const closed = `127.0.0.1:${(listener.address() as AddressInfo).port}`;
    listener.close();
    await once(listener, 'close');
    const port = await start([closed]);
    expect(await healthOf(port)).toMatchObject({ status: 503, canReach: [closed] });
  });

  it('notices when a way opens, and when it is closed again', { timeout: 30_000 }, async () => {
    vi.useFakeTimers({ toFake: ['setInterval'] });
    onTestFinished(() => void vi.useRealTimers());
    const somebody = await listen();
    const addresses = [NOBODY];
    const port = await start(addresses);
    expect(await ask(port, RED)).toMatchObject({ status: 200 });

    addresses[0] = somebody;
    expect(await healthOf(port)).toMatchObject({ status: 200 });
    vi.advanceTimersByTime(10 * 60_000);
    await expect.poll(() => healthOf(port), { timeout: 8000 }).toMatchObject({ status: 503 });
    expect(await ask(port, RED)).toMatchObject({ error: 'NOT_CLOSED_OFF' });

    addresses[0] = NOBODY;
    await expect.poll(() => healthOf(port), { timeout: 8000 }).toMatchObject({ status: 200 });
    expect(await ask(port, RED)).toMatchObject({ status: 200 });
  });
});
