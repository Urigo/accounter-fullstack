import { spawn } from 'node:child_process';
import { findPackageJSON } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Kind } from './kind.js';

const DRAWING = fileURLToPath(new URL('./drawing', import.meta.url));
const LARGEST_ANSWER = 50 * 2 ** 20;

/** The folder of an installed package, as the package `user` finds it. */
const folder = (name: string, user = DRAWING) =>
  dirname(findPackageJSON(name, pathToFileURL(join(user, 'index.js')))!);

// A drawing process reads its own code and its libraries. Never all of node_modules: there are links
// in it to the other packages of this repo, and Node follows links out of a permitted folder.
const sharp = folder('sharp');
const READABLE = [
  DRAWING,
  folder('pdfjs-dist'),
  folder('@expo-google-fonts/arimo'),
  folder('@expo-google-fonts/cousine'),
  folder('@expo-google-fonts/tinos'),
  folder('libheif-js'),
  // The native parts of the canvas and of sharp are packages next to them, one for each system.
  join(folder('@napi-rs/canvas'), '..'),
  sharp,
  join(sharp, '../@img'),
  folder('detect-libc', sharp),
  folder('semver', sharp),
];

const FLAGS = [
  '--permission',
  ...READABLE.map(path => `--allow-fs-read=${path}`),
  // For the libraries and the guard. ./drawing/program.ts gives both up before it reads a file.
  '--allow-addons',
  '--allow-worker',
  '--disallow-code-generation-from-strings',
  '--no-warnings',
];

/** Which page of the file to draw, and how large. */
export type Wanted = { kind: Kind; page: number; dpi: number };

/** DRAWN, one of the errors of the interface, or what only the log tells apart. */
export type Answer = { outcome: string; pages?: number; picture?: Buffer };

/**
 * Starts a process that loads its libraries and waits for its one file. With `showErrors` it writes
 * what goes wrong to the log of this service, which must not happen with a file of a customer.
 */
export function startProcess({
  program = join(DRAWING, 'program.js'),
  showErrors = false,
}: { program?: string; showErrors?: boolean } = {}) {
  const child = spawn(process.execPath, [...FLAGS, program, String(process.pid)], {
    env: {},
    stdio: ['pipe', 'ignore', showErrors ? 'inherit' : 'ignore', 'pipe'],
  });
  const kill = () => child.kill('SIGKILL');
  const ended = new Promise<void>(resolve => child.once('close', () => resolve()));
  child.on('error', () => {}); // it could not be started: 'close' follows, and it has said nothing
  child.stdin!.on('error', () => {}); // it may end before it has read the whole file

  const said: Buffer[] = [];
  let length = 0;
  child.stdio[3]!.on('data', (part: Buffer) => {
    said.push(part);
    length += part.length;
    if (length > LARGEST_ANSWER) kill();
  });

  return {
    hasEnded: () => child.exitCode !== null || child.signalCode !== null,

    /** Draws one page of one file. Answers when the process is gone, whatever became of it. */
    async draw(file: Buffer, wanted: Wanted, signal: AbortSignal): Promise<Answer> {
      signal.addEventListener('abort', kill);
      if (signal.aborted) kill();
      child.stdin!.write(JSON.stringify(wanted) + '\n');
      child.stdin!.end(file);
      await ended;
      signal.removeEventListener('abort', kill);
      const answer = read(Buffer.concat(said), child.exitCode === 0);
      if (answer.outcome !== 'CRASHED') return answer;
      if (signal.aborted) return { outcome: 'TOO_SLOW' };
      // By the system, when the machine has no memory left, or by this service, for an endless answer.
      return child.signalCode === 'SIGKILL' ? { outcome: 'KILLED' } : answer;
    },

    async end() {
      kill();
      await ended;
    },
  };
}

/**
 * A process says `ready`, then a line of JSON, then the picture. It may end at any point, and one that
 * a file has taken over may say anything.
 */
function read(said: Buffer, isComplete: boolean): Answer {
  if (!said.length) return { outcome: 'NOT_STARTED' };
  const line = said.subarray(said.indexOf('\n') + 1);
  const endOfLine = line.indexOf('\n');
  try {
    const { error, pages } = JSON.parse(line.toString('utf8', 0, endOfLine));
    if (['DAMAGED', 'LOCKED', 'TOO_LARGE'].includes(error)) return { outcome: error };
    if (Number.isSafeInteger(pages)) {
      if (error === 'NO_SUCH_PAGE') return { outcome: error, pages };
      if (isComplete) return { outcome: 'DRAWN', pages, picture: line.subarray(endOfLine + 1) };
    }
  } catch {
    // It ended before it had an answer.
  }
  return { outcome: 'CRASHED' };
}
