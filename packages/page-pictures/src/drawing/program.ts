import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { buffer } from 'node:stream/consumers';
import { Worker } from 'node:worker_threads';
import type { Drawn } from './picture.js';

// The program that opens a file. It runs in a process of its own, under the limits of ../process.ts.

// The canvas reads this while it loads. It looks at the fonts of the machine only for a letter that is
// in none of ours then, instead of loading them all, which would take 70 MB.
process.env['DISABLE_SYSTEM_FONTS_LOAD'] = '1';
const { drawPdf } = await import('./pdf.js');
const { drawPhoto } = await import('./photo.js');
const service = Number(process.argv[2]);
await once(new Worker(new URL('./guard.js', import.meta.url), { workerData: service }), 'online');

// The libraries are loaded and the guard runs: nobody needs these rights any more.
process.permission.drop('addon');
process.permission.drop('worker');
writeFileSync(3, 'ready\n');

const input = await buffer(process.stdin);
const endOfLine = input.indexOf('\n');
if (endOfLine < 0) process.exit(); // the service ended before a file came
const { kind, page, dpi } = JSON.parse(input.toString('utf8', 0, endOfLine));
const file = input.subarray(endOfLine + 1);

let drawn: Drawn;
try {
  drawn = await (kind === 'pdf' ? drawPdf(file, page, dpi) : drawPhoto(file, kind, page, dpi));
} catch {
  drawn = { error: 'DAMAGED' };
}
writeFileSync(3, JSON.stringify({ ...drawn, picture: undefined }) + '\n');
if ('picture' in drawn) writeFileSync(3, drawn.picture);
process.exit();
