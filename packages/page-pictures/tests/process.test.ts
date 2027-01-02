import { execFileSync, fork, spawn, type ChildProcess } from 'node:child_process';
import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import { once } from 'node:events';
import { cpSync, rmSync, writeFileSync } from 'node:fs';
import { buffer, text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import { pdf, slow } from './files.js';
import { colours } from './pictures.js';
import { ask, draw, startPagePictures, startProcess } from './service.js';

const path = (name: string) => fileURLToPath(new URL(name, import.meta.url));
const RED = pdf({ content: '1 0 0 rg 0 0 600 800 re f' });
const WANTED = { kind: 'pdf', page: 1, dpi: 200 } as const;

beforeAll(() => void vi.spyOn(console, 'log').mockImplementation(() => {}));

describe('the sandbox', () => {
  /** What ./probe.ts has found out. It stands behind the picture, which ends with FF D9. */
  const report = (said: Buffer) =>
    JSON.parse(said.subarray(said.lastIndexOf(Buffer.from([0xff, 0xd9])) + 2).toString()) as {
      results: Record<string, string>;
      environment: string[];
    };

  it('lets a process do nothing but draw', async () => {
    vi.stubEnv('SECRET', 'of the service');
    const drawing = startProcess({ program: path('./probe.ts') });
    const answer = await drawing.draw(RED, WANTED, AbortSignal.timeout(20_000));
    expect(answer).toMatchObject({ outcome: 'DRAWN', pages: 1 });
    expect(await colours(answer.picture!, 1, 1)).toBe('red');

    const { results, environment } = report(answer.picture!);
    expect(results).toEqual({
      'read a file': 'ERR_ACCESS_DENIED',
      'read the settings of this package': 'ERR_ACCESS_DENIED',
      'see what files there are': 'ERR_ACCESS_DENIED',
      'write a file': 'ERR_ACCESS_DENIED',
      'start a process': 'ERR_ACCESS_DENIED',
      'open a connection': 'ERR_ACCESS_DENIED',
      'ask for an address': 'ERR_ACCESS_DENIED',
      'wait for connections': 'ERR_ACCESS_DENIED',
      'start a thread': 'ERR_ACCESS_DENIED',
      'load a native library': 'ERR_ACCESS_DENIED',
      'run text as code': 'Code generation from strings disallowed for this context',
      'read a picture with sharp': 'Input file contains unsupported image format',
      'write a picture with sharp': 'jpegsave: operation is blocked',
    });
    // macOS, Node on Linux, sharp and the drawing program itself set these.
    const own = [
      '__CF_USER_TEXT_ENCODING',
      'UV_USE_IO_URING',
      'VIPSHOME',
      'DISABLE_SYSTEM_FONTS_LOAD',
    ];
    expect(environment.filter(name => !own.includes(name))).toEqual([]);
  });

  it('does not let a process fill the memory of the service', async () => {
    const drawing = startProcess({ program: path('./flood.ts') });
    const answer = await drawing.draw(RED, WANTED, AbortSignal.timeout(20_000));
    expect(answer).toEqual({ outcome: 'KILLED' });
  });

  it('is what stops it: without its limits the same attempts succeed', async () => {
    const child = spawn(process.execPath, [path('./probe.ts'), String(process.pid)], {
      stdio: ['pipe', 'ignore', 'inherit', 'pipe'],
    });
    child.stdin!.end(Buffer.concat([Buffer.from(JSON.stringify(WANTED) + '\n'), RED]));
    const { results } = report(await buffer(child.stdio[3] as NodeJS.ReadableStream));
    expect(results).toMatchObject({
      'read a file': 'done',
      'read the settings of this package': 'done',
      'see what files there are': 'done',
      'write a file': 'done',
      'start a process': 'done',
      'open a connection': 'ECONNREFUSED', // it got as far as the other side
      'wait for connections': 'done',
      'start a thread': 'done',
      'load a native library': 'ERR_DLOPEN_FAILED',
      'run text as code': 'done',
    });
  });
});

it('opens each file in a process of its own, after the one before is gone', async () => {
  const events: string[] = [];
  const pids: number[] = [];
  const watch = (message: unknown) => {
    const { process: child } = message as { process: ChildProcess };
    child.once('spawn', () => {
      const { stdin, pid } = child;
      const end = stdin!.end.bind(stdin) as (file: Buffer) => typeof stdin;
      stdin!.end = ((file: Buffer) => {
        pids.push(pid!);
        events.push(`file to ${pids.length}`);
        return end(file);
      }) as never;
      child.once('exit', () => {
        if (pids.includes(pid!)) events.push(`${pids.indexOf(pid!) + 1} gone`);
      });
    });
  };
  const service = await startPagePictures({ port: 0, drawingsAtOnce: 1 });
  expect((await fetch(`http://127.0.0.1:${service.port}/health`)).status).toBe(200);
  subscribe('child_process', watch);
  // The process that was started ahead is not watched, so it takes the first file.
  await draw(service.port, RED);
  const answers = await Promise.all([1, 2, 3].map(() => draw(service.port, RED)));
  unsubscribe('child_process', watch);
  await service.close();
  expect(answers).toHaveLength(3);
  expect(new Set(pids).size).toBe(3);
  expect(events).toEqual(['file to 1', '1 gone', 'file to 2', '2 gone', 'file to 3', '3 gone']);
});

describe('the program', () => {
  const env = { PORT: '0' };
  /** Starts the program, and ends it with the test, also when the test fails. */
  function start(settings = {}, file = path('../dist/main.js')) {
    const service = spawn(process.execPath, [file], { env: { ...env, ...settings } });
    onTestFinished(() => void service.kill('SIGKILL'));
    return service;
  }
  const children = (pid: number) =>
    execFileSync('ps', ['-axo', 'pid=,ppid='], { encoding: 'utf8' })
      .split('\n')
      .map(line => line.trim().split(/\s+/).map(Number))
      .filter(([, parent]) => parent === pid)
      .map(([child]) => child!);
  const isAlive = (pid: number) => {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };
  /** Waits for the line with the port, and until one process draws and the next one is ready. */
  async function drawing(service: ChildProcess, file: Buffer) {
    const [line] = (await once(service.stdout!, 'data')) as [Buffer];
    const { port } = JSON.parse(line.toString()) as { port: number };
    expect((await fetch(`http://127.0.0.1:${port}/health`)).status).toBe(200);
    const answer = ask(port, file).catch(() => 'no answer');
    await expect.poll(() => children(service.pid!).length, { timeout: 5000 }).toBeGreaterThan(1);
    await new Promise(resolve => setTimeout(resolve, 300));
    return { port, answer, processes: children(service.pid!) };
  }

  it('lets a drawing finish after SIGTERM, and then ends with all its processes', async () => {
    const service = start();
    const { port, answer, processes } = await drawing(service, slow(300));
    service.kill('SIGTERM');
    const ended = once(service, 'exit');
    await new Promise(resolve => setTimeout(resolve, 50));
    await expect(ask(port, RED)).rejects.toThrow('fetch failed');
    expect(await answer).toMatchObject({ status: 200 });
    expect(await ended).toEqual([0, null]);
    expect(processes.filter(isAlive)).toEqual([]);
  });

  it('leaves no process behind when it is killed', async () => {
    const service = start();
    const { processes } = await drawing(service, slow());
    expect(processes).toHaveLength(2); // the one that draws, and the next one
    service.kill('SIGKILL');
    try {
      await expect.poll(() => processes.filter(isAlive), { timeout: 3000 }).toEqual([]);
    } finally {
      processes.filter(isAlive).forEach(pid => process.kill(pid, 'SIGKILL'));
    }
  });

  it('goes on when the system ends its processes, as it does without memory', async () => {
    const service = start();
    const { port, answer, processes } = await drawing(service, slow());
    processes.forEach(pid => process.kill(pid, 'SIGKILL'));
    expect(await answer).toMatchObject({ status: 413, error: 'TOO_LARGE' });
    expect(await ask(port, RED)).toMatchObject({ status: 200 });
    service.kill('SIGTERM');
    await once(service, 'exit');
  });

  it('ends with the program that has started it', async () => {
    const service = fork(path('../dist/main.js'), { env, silent: true });
    onTestFinished(() => void service.kill('SIGKILL'));
    await once(service.stdout!, 'data');
    service.disconnect();
    expect(await once(service, 'exit')).toEqual([0, null]);
  });

  it('does not start with a setting that makes no sense', async () => {
    const service = start({ DRAWINGS_AT_ONCE: 'many' });
    const [ending, said] = await Promise.all([once(service, 'exit'), text(service.stderr)]);
    expect(said).toContain('DRAWINGS_AT_ONCE must be a whole number');
    expect(ending).toEqual([1, null]);
  });

  it('takes the addresses that it must not reach from its settings', async () => {
    const wrong = start({ MUST_NOT_REACH: '127.0.0.1:1 accounter' });
    expect(await text(wrong.stderr)).toContain(
      'takes addresses such as 10.0.0.4:5432, not "accounter"',
    );

    // Nobody listens there, and this machine says so.
    const service = start({ MUST_NOT_REACH: ' 127.0.0.1:1\n127.0.0.1:2 ' });
    const [line] = (await once(service.stdout, 'data')) as [Buffer];
    const { port } = JSON.parse(line.toString()) as { port: number };
    const response = await fetch(`http://127.0.0.1:${port}/health`);
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ canReach: ['127.0.0.1:1', '127.0.0.1:2'] });
  });

  it('is not healthy when it cannot draw', async () => {
    const broken = path('../../../node_modules/.cache/page-pictures-broken');
    cpSync(path('../dist'), broken, { recursive: true });
    writeFileSync(`${broken}/drawing/program.js`, 'throw new Error("No such library");');
    const service = start({}, `${broken}/main.js`);
    try {
      const [line] = (await once(service.stdout, 'data')) as [Buffer];
      const { port } = JSON.parse(line.toString()) as { port: number };
      expect((await fetch(`http://127.0.0.1:${port}/health`)).status).toBe(503);
      expect(await ask(port, RED)).toMatchObject({ status: 503, error: 'BUSY' });
    } finally {
      service.kill('SIGTERM');
      rmSync(broken, { recursive: true });
    }
    expect(await text(service.stderr)).toContain('No such library');
  });
});
