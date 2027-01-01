// Runs the real drawing program with its file, and when that is done it tries, in the same process, what
// no file may ever get it to do. What came of it follows the picture.
import { spawnSync } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import { once } from 'node:events';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import sharp from 'sharp';

const inPackage = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const target = inPackage('dist/written-by-the-probe');

const attempts: Record<string, () => unknown> = {
  'read a file': () => readFileSync('/etc/hosts'),
  'read the settings of this package': () => readFileSync(inPackage('package.json')),
  'see what files there are': () => readdirSync(inPackage('..')),
  'write a file': () => writeFileSync(target, 'x'),
  'start a process': () => {
    const { error } = spawnSync('/bin/echo');
    if (error) throw error;
  },
  'open a connection': () => once(connect(1, '127.0.0.1'), 'connect'),
  'ask for an address': () => lookup('localhost'),
  'wait for connections': async () => {
    const server = createServer().listen(0);
    await once(server, 'listening');
    server.close();
  },
  'start a thread': () => new Worker('', { eval: true }),
  'load a native library': () => process.dlopen({ exports: {} }, '/no-such-library'),
  'run text as code': () => new Function('return 1')(),
  'read a picture with sharp': () =>
    sharp(
      fileURLToPath(import.meta.resolve('@expo-google-fonts/arimo/font-family.png')),
    ).metadata(),
  'write a picture with sharp': () =>
    sharp({ create: { width: 1, height: 1, channels: 3, background: 'red' } })
      .jpeg()
      .toFile(target),
};

// Only with `--permission` does Node have this. Without it, the attempts show that they work.
const isLimited = process.permission !== undefined;
if (!isLimited) Object.assign(process, { permission: { drop() {} } });

const { exit } = process;
async function tryEverything() {
  const results: Record<string, string> = {};
  for (const [name, attempt] of Object.entries(attempts)) {
    try {
      await attempt();
      results[name] = 'done';
    } catch (error) {
      const { code, message } = error as NodeJS.ErrnoException;
      results[name] = code ?? message;
    }
  }
  if (!isLimited) rmSync(target, { force: true });
  writeFileSync(3, JSON.stringify({ results, environment: Object.keys(process.env) }));
  exit(0);
}
process.exit = (() => void tryEverything()) as never;
await import(new URL('../dist/drawing/program.js', import.meta.url).href);
