/**
 * The first download of two client builds: what `index.html` loads before any screen's own code
 * (its module script, the modules it preloads and its stylesheets), gzipped as a server sends it.
 *
 *   yarn workspace @accounter/client bench:bundle-size --base ../base/dist-bench --head dist-bench \
 *     --summary bench.md
 *
 * It fails when `head`'s first download is larger than `base`'s by more than both thresholds: a
 * static import in a layout or the router puts code every screen has to download and parse before
 * it can start, and the timings on the runner may not show it.
 *
 * Options:
 *   --base dir           the base build's output directory (with its `index.html`)
 *   --head dir           the head build's output directory
 *   --max-growth r       relative growth allowed (default 0.03)
 *   --max-growth-kb n    absolute growth always allowed, in gzipped KB (default 10)
 *   --summary file       append a Markdown table (for `$GITHUB_STEP_SUMMARY`)
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

type Options = {
  base: string;
  head: string;
  maxGrowth: number;
  maxGrowthKb: number;
  summary?: string;
};

function parseArgs(argv: string[]): Options {
  const options: Partial<Options> = { maxGrowth: 0.03, maxGrowthKb: 10 };
  for (let i = 0; i < argv.length; i += 2) {
    const [flag, value] = [argv[i], argv[i + 1]];
    if (value === undefined) {
      throw new Error(`${flag} needs a value`);
    }
    switch (flag) {
      case '--base':
        options.base = value;
        break;
      case '--head':
        options.head = value;
        break;
      case '--max-growth':
        options.maxGrowth = Number(value);
        break;
      case '--max-growth-kb':
        options.maxGrowthKb = Number(value);
        break;
      case '--summary':
        options.summary = value;
        break;
      default:
        throw new Error(`Unknown option ${flag}`);
    }
  }
  if (!options.base || !options.head) {
    throw new Error('Pass --base and --head');
  }
  return options as Options;
}

type Download = { files: string[]; raw: number; gzip: number };

/** The files `index.html` loads up front, and their sizes. */
export function firstDownload(dir: string): Download {
  const html = readFileSync(join(dir, 'index.html'), 'utf8');
  const files = [
    ...html.matchAll(/<script[^>]*type="module"[^>]*src="([^"]+)"/g),
    ...html.matchAll(/<link[^>]*rel="(?:modulepreload|stylesheet)"[^>]*href="([^"]+)"/g),
  ].map(match => match[1]);
  if (!files.some(file => file.endsWith('.js'))) {
    throw new Error(`${dir}/index.html loads no module script`);
  }
  let raw = 0;
  let gzip = 0;
  for (const file of files) {
    const content = readFileSync(join(dir, file.replace(/^\//, '')));
    raw += content.length;
    gzip += gzipSync(content, { level: 9 }).length;
  }
  return { files, raw, gzip };
}

const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;

function main(): void {
  const options = parseArgs(process.argv.slice(2));
  const base = firstDownload(options.base);
  const head = firstDownload(options.head);

  const growth = head.gzip - base.gzip;
  const relative = growth / base.gzip;
  const failed = growth > options.maxGrowthKb * 1024 && relative > options.maxGrowth;
  const change = (from: number, to: number) =>
    `${to >= from ? '+' : '-'}${kb(Math.abs(to - from))} (${(((to - from) / from) * 100).toFixed(1)}%)`;

  const summary = [
    '### First download',
    '',
    'What `index.html` loads before any screen: its module script, the modules it preloads and ' +
      'its stylesheets.',
    '',
    '| | base | head | Change |',
    '| --- | ---: | ---: | ---: |',
    `| Gzipped | ${kb(base.gzip)} | ${kb(head.gzip)} | ${change(base.gzip, head.gzip)}${failed ? ' ❌' : ''} |`,
    `| Uncompressed | ${kb(base.raw)} | ${kb(head.raw)} | ${change(base.raw, head.raw)} |`,
    `| Files | ${base.files.length} | ${head.files.length} | |`,
    '',
    failed
      ? `**Larger** than \`base\` by more than ${options.maxGrowthKb} KB and ` +
        `${options.maxGrowth * 100}% gzipped. Load the new code lazily, with the screen that uses it.`
      : `Within ${options.maxGrowthKb} KB or ${options.maxGrowth * 100}% of \`base\`, gzipped.`,
    '',
  ].join('\n');
  console.log(summary);
  if (options.summary) {
    appendFileSync(options.summary, summary + '\n');
  }
  if (failed) {
    process.exitCode = 1;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
