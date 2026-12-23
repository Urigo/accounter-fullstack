/* oxlint-disable no-console -- a command-line tool: it reports on stdout */
/**
 * Load benchmark for the All Charges screen: compares builds of the client against one server.
 *
 * Each target is a served production build of the client (`vite preview`) that authenticates with
 * dev auth. The script loads the screen in a fresh browser context (cold cache) once per target per
 * round, alternating the order every round so drift on the machine hits every target alike, and
 * reports the median of each metric. With `--compare base,head` it exits non-zero when `head` is
 * slower than `base` on a gated metric by more than both thresholds, in two passes running: what
 * the first pass finds slower is measured again, and fails only if it is slower again (see
 * `SIGNIFICANCE`).
 *
 * It reads the page only through what every version of the screen has (the table rows and the
 * "Showing N of M charges" line), so it can run an older build against a newer one.
 *
 *   yarn workspace @accounter/client bench:all-charges \
 *     --target base=http://localhost:4191 --target head=http://localhost:4192 \
 *     --rounds 10 --compare base,head --out bench.json --summary bench.md
 *
 * CI runs it on every pull request that touches the client (`.github/workflows/client-bench.yml`);
 * `e2e/README.md` says how to run it locally.
 *
 * Options:
 *   --target label=url   a served client build; repeat for each one (at least one)
 *   --path p             the screen to load (default `/charges`), e.g. with a `chargesFilters` param;
 *                        `{business}` in it stands for the id of the business `--business` names
 *   --business name      the business whose id `{business}` stands for, looked up in the e2e database
 *   --name text          what the summary calls the screen (default `All Charges`)
 *   --filter json        load `/charges` with this filter, encoded as the app encodes it in the URL
 *   --rounds n           measured rounds per pass (default 7), after one warm-up round that is
 *                        discarded
 *   --cpu-throttle n     Chromium CPU slowdown factor (default 1); 4 makes client work dominate
 *   --compare a,b        gate `b` against `a`
 *   --max-regression r   relative slowdown allowed on a gated metric (default 0.15)
 *   --min-delta-ms n     absolute slowdown always allowed, so noise on small numbers passes (default 50)
 *   --out file           write every run and the medians as JSON
 *   --summary file       write a Markdown table (for `$GITHUB_STEP_SUMMARY`)
 *
 * Besides the timings, `--compare` fails `head` when every one of its loads sent more GraphQL
 * requests than every load of `base`: a request the screen did not send before is a regression on
 * every connection, however the timings came out on the runner.
 */
import { appendFileSync, writeFileSync } from 'node:fs';
import pg from 'pg';
import { chromium, type Browser, type Page, type Request } from '@playwright/test';
import { e2eDatabase } from '../env.js';
import { HEADER_OPERATIONS } from '../header-operations.js';

type Options = {
  targets: { label: string; url: string }[];
  path: string;
  name: string;
  business?: string;
  rounds: number;
  cpuThrottle: number;
  compare?: [string, string];
  maxRegression: number;
  minDeltaMs: number;
  out?: string;
  summary?: string;
};

function parseArgs(argv: string[]): Options {
  const options: Options = {
    targets: [],
    path: '/charges',
    name: 'All Charges',
    rounds: 7,
    cpuThrottle: 1,
    maxRegression: 0.15,
    minDeltaMs: 50,
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = argv[++i];
    if (value === undefined) {
      throw new Error(`${flag} needs a value`);
    }
    switch (flag) {
      case '--target': {
        const [label, url] = value.split(/=(.*)/s);
        if (!label || !url) {
          throw new Error(`--target takes label=url, got "${value}"`);
        }
        options.targets.push({ label, url: url.replace(/\/$/, '') });
        break;
      }
      case '--path':
        options.path = value;
        break;
      case '--filter': {
        // As the screen writes it: the JSON, URI-encoded, as a search param (encoded again).
        const params = new URLSearchParams({
          chargesFilters: encodeURIComponent(JSON.stringify(JSON.parse(value))),
        });
        options.path = `/charges?${params}`;
        break;
      }
      case '--name':
        options.name = value;
        break;
      case '--business':
        options.business = value;
        break;
      case '--rounds':
        options.rounds = Number(value);
        break;
      case '--cpu-throttle':
        options.cpuThrottle = Number(value);
        break;
      case '--compare': {
        const [base, head] = value.split(',');
        options.compare = [base, head];
        break;
      }
      case '--max-regression':
        options.maxRegression = Number(value);
        break;
      case '--min-delta-ms':
        options.minDeltaMs = Number(value);
        break;
      case '--out':
        options.out = value;
        break;
      case '--summary':
        options.summary = value;
        break;
      default:
        throw new Error(`Unknown option ${flag}`);
    }
  }
  if (options.targets.length === 0) {
    throw new Error('Pass at least one --target label=url');
  }
  if (options.compare) {
    for (const label of options.compare) {
      if (!options.targets.some(target => target.label === label)) {
        throw new Error(`--compare names "${label}", which is not a --target`);
      }
    }
  }
  return options;
}

/** What one load of the screen measured. Times are from the start of the navigation. */
type Run = {
  /** The first row of charges is on screen. */
  firstRowMs: number;
  /**
   * The screen is done: the last answer to one of its GraphQL requests, once none has been in
   * flight for `QUIET_MS`. That takes in the deferred row fields and the lookups the screen makes
   * (filters, counterparties, tags), but not the header's and sidebar's own reads
   * (`HEADER_OPERATIONS`), which the app holds back until the page has loaded.
   */
  settledMs: number;
  /** Main-thread time beyond 50 ms per task, until settled (as in Total Blocking Time). */
  blockingMs: number;
  /** GraphQL requests until settled. */
  graphqlRequests: number;
  /** Elements in the document once settled. */
  domNodes: number;
  /** JS heap in use once settled. */
  heapMb: number;
  /** Scrolling to the end of the list until the next window of rows is shown. */
  nextWindowMs: number | null;
  /** The GraphQL operations sent until settled, by name, to explain a change in the count. */
  operations: string[];
};

type Metric = Exclude<keyof Run, 'operations'>;

const METRICS: { key: Metric; label: string; unit: string; gated: boolean }[] = [
  { key: 'firstRowMs', label: 'First rows', unit: 'ms', gated: true },
  { key: 'settledMs', label: 'Settled', unit: 'ms', gated: true },
  { key: 'blockingMs', label: 'Blocking time', unit: 'ms', gated: true },
  { key: 'nextWindowMs', label: 'Next window on scroll', unit: 'ms', gated: true },
  { key: 'graphqlRequests', label: 'GraphQL requests', unit: '', gated: false },
  { key: 'domNodes', label: 'DOM nodes', unit: '', gated: false },
  { key: 'heapMb', label: 'JS heap', unit: 'MB', gated: false },
];

const QUIET_MS = 1000;

const TIMEOUT_MS = 60_000;

/** Records, from the very start of the page, the moments the benchmark reads. */
const INIT_SCRIPT = `
(() => {
  const marks = { firstRow: null, longTasks: [] };
  window.__bench = marks;
  new PerformanceObserver(list => {
    for (const entry of list.getEntries()) marks.longTasks.push([entry.startTime, entry.duration]);
  }).observe({ type: 'longtask', buffered: true });
  // A row of charges, not the one-cell row a table shows while it loads or has no results.
  const check = () => {
    if (marks.firstRow !== null) return;
    const row = document.querySelector('table tbody tr:not(:has(td[colspan]))');
    if (row && row.textContent && row.textContent.trim()) marks.firstRow = performance.now();
  };
  new MutationObserver(check).observe(document, { childList: true, subtree: true });
})();
`;

/** Waits until no GraphQL request has been in flight for `QUIET_MS`; returns when the last ended. */
async function waitForQuiet(page: Page, inFlight: Set<unknown>, lastEnd: { at: number }) {
  const deadline = Date.now() + TIMEOUT_MS;
  for (;;) {
    if (Date.now() > deadline) {
      throw new Error('GraphQL traffic did not settle');
    }
    if (inFlight.size === 0 && Date.now() - lastEnd.at >= QUIET_MS) {
      return;
    }
    await page.waitForTimeout(100);
  }
}

async function measure(browser: Browser, url: string, cpuThrottle: number): Promise<Run> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  try {
    if (cpuThrottle > 1) {
      const cdp = await context.newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuThrottle });
    }
    await page.addInitScript(INIT_SCRIPT);

    const inFlight = new Set<unknown>();
    const lastEnd = { at: Date.now() };
    const operations: string[] = [];
    // When the screen's own requests (not the header's) were answered, in epoch milliseconds.
    const screenAnswers: number[] = [];
    const screenRequests = new Set<Request>();
    const isGraphql = (requestUrl: string) => requestUrl.includes('/graphql');
    page.on('request', request => {
      if (isGraphql(request.url()) && request.method() === 'POST') {
        let name = '?';
        try {
          name = (request.postDataJSON() as { operationName?: string }).operationName ?? '?';
        } catch {
          // not JSON: a file upload
        }
        operations.push(name);
        inFlight.add(request);
        if (!HEADER_OPERATIONS.has(name)) {
          screenRequests.add(request);
        }
      }
    });
    const done = (request: Request) => {
      if (inFlight.delete(request)) {
        lastEnd.at = Date.now();
      }
      if (screenRequests.delete(request)) {
        const { startTime, responseEnd } = request.timing();
        screenAnswers.push(responseEnd >= 0 ? startTime + responseEnd : Date.now());
      }
    };
    page.on('requestfinished', done);
    page.on('requestfailed', done);

    await page.goto(url, { waitUntil: 'commit' });
    await page.waitForFunction(
      () =>
        (window as unknown as { __bench: { firstRow: number | null } }).__bench.firstRow !== null,
      null,
      {
        timeout: TIMEOUT_MS,
        polling: 50,
      },
    );
    await waitForQuiet(page, inFlight, lastEnd);

    const settled = await page.evaluate(answers => {
      const marks = (
        window as unknown as { __bench: { firstRow: number; longTasks: [number, number][] } }
      ).__bench;
      const settledAt = Math.max(marks.firstRow, ...answers.map(at => at - performance.timeOrigin));
      const blocking = marks.longTasks
        .filter(([start]) => start <= settledAt)
        .reduce((sum, [, duration]) => sum + Math.max(0, duration - 50), 0);
      const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
      return {
        firstRowMs: marks.firstRow,
        settledMs: settledAt,
        blockingMs: blocking,
        domNodes: document.getElementsByTagName('*').length,
        heapMb: memory ? memory.usedJSHeapSize / 1024 / 1024 : 0,
      };
    }, screenAnswers);

    // The next window: scroll the last row into view and wait for more rows than before.
    const graphqlRequests = operations.length;
    const settledOperations = [...operations].sort();
    let nextWindowMs: number | null = null;
    const rows = page.locator('table tbody tr');
    const before = await rows.count();
    const countLine = page.getByTestId('charges-count');
    const countText = (await countLine.count()) ? await countLine.textContent() : null;
    const [, shown, total] = countText?.match(/Showing (\d+) of (\d+)/) ?? [];
    if (shown && total && Number(shown) < Number(total)) {
      const start = Date.now();
      await rows.last().scrollIntoViewIfNeeded();
      await page.waitForFunction(
        ([selector, count]) =>
          document.querySelectorAll(selector as string).length > (count as number),
        ['table tbody tr', before] as const,
        { timeout: TIMEOUT_MS, polling: 16 },
      );
      nextWindowMs = Date.now() - start;
    }

    return { ...settled, graphqlRequests, nextWindowMs, operations: settledOperations };
  } finally {
    await context.close();
  }
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function medians(runs: Run[]): Record<Metric, number | null> {
  const result = {} as Record<Metric, number | null>;
  for (const { key } of METRICS) {
    const values = runs.map(run => run[key]).filter((value): value is number => value !== null);
    result[key] = values.length ? median(values) : null;
  }
  return result;
}

function valuesOf(runs: Run[], key: Metric): number[] {
  return runs.map(run => run[key]).filter((value): value is number => value !== null);
}

/**
 * One-sided Mann-Whitney U test: the probability of `head` looking at least this much larger than
 * `base` by chance, when both come from the same distribution. Normal approximation with a tie
 * correction, which holds from about eight runs a side. It looks at every run, not just the
 * medians, so one noisy stretch on the machine does not fail the comparison.
 */
function pHeadLarger(base: number[], head: number[]): number {
  const all = [
    ...base.map(value => ({ value, head: false })),
    ...head.map(value => ({ value, head: true })),
  ].sort((a, b) => a.value - b.value);
  const ranks: number[] = [];
  let tieTerm = 0;
  for (let i = 0; i < all.length;) {
    let j = i;
    while (j + 1 < all.length && all[j + 1].value === all[i].value) {
      j++;
    }
    const ties = j - i + 1;
    tieTerm += ties ** 3 - ties;
    for (let k = i; k <= j; k++) {
      ranks[k] = (i + j) / 2 + 1;
    }
    i = j + 1;
  }
  const n1 = head.length;
  const n2 = base.length;
  const n = n1 + n2;
  const rankSum = all.reduce((sum, entry, index) => sum + (entry.head ? ranks[index] : 0), 0);
  const u = rankSum - (n1 * (n1 + 1)) / 2;
  const mean = (n1 * n2) / 2;
  const variance = ((n1 * n2) / 12) * (n + 1 - tieTerm / (n * (n - 1)));
  if (variance <= 0) {
    return 1;
  }
  const z = (u - mean - 0.5) / Math.sqrt(variance);
  return 1 - normalCdf(z);
}

function normalCdf(z: number): number {
  // Abramowitz and Stegun 7.1.26, through the error function.
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf =
    1 -
    t *
      (0.254829592 +
        t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) *
      Math.exp(-x * x);
  return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

/**
 * A gated metric is slower only on a difference this unlikely to be noise, and fails only when a
 * second pass of fresh loads finds it slower again.
 *
 * Why one pass is not enough. Measured in December 2026 on the per-load results CI uploads: 760
 * runs of a page in 518 jobs (10 rounds, CPU slowed 4×), without the five branches that moved all
 * three pages at once. A job then ran the three pages one after the other; "job" below is that:
 * one pull request's three pages.
 *
 * - Nothing favours a build. Within a run the loads of the two builds are interchangeable:
 *   shuffling them between the builds predicts how far apart the medians land (the variance of
 *   the standardised difference is 0.8 to 1.2 for every page and metric), `head` is the slower one
 *   in 46 to 57% of runs, and which build was slower on one page of a job says nothing about the
 *   next page (rank correlation -0.14 to 0.09). So p means what it says, and the ports, the folders
 *   the builds are served from, the order of the rounds and the hashes in the file names do not
 *   move it.
 * - But a job compares nine timings, and the thresholds do not protect blocking time. It adds up
 *   what each long task spends beyond 50 ms, so it moves much more from load to load: the medians
 *   of one build measured twice differ by 6 to 8% (standard deviation), against 2 to 3% for first
 *   rows. 15% is five to nine of those for first rows and about two for blocking time. With both
 *   builds drawn from the same loads, one pass finds blocking time slower in 0.9% of All Charges
 *   runs and 1.5% of runs of the business page's Charges tab, and some timing in 2.7% of jobs:
 *   about one job a day. The history agrees: on blocking time the gate fired 8 times against
 *   `head` and, turned round, would have fired 5 times against `base`, where 6 of each are
 *   expected from noise.
 * - Two passes that must agree fail 0.05% of jobs that have nothing to find, and the second runs
 *   only when the first finds something. The price is paid near the threshold. Blocking time
 *   slower by 30% fails 92% of All Charges runs (96% with one pass) and 79% on the Charges tab
 *   (88%), and by 50% at least 99% on both. On the Transactions tab, where blocking time is about
 *   200 ms and the 50 ms floor is the higher threshold, 30% slower fails 55% (64%). First rows
 *   slower by 20% fails 93 to 98% (96 to 99%).
 *
 * Considered instead, by the share of jobs with nothing to find that still fail: 20 rounds in one
 * pass (1.4%, on every job's time), p < 0.01 (0.7%), and a 25% threshold (0.5%, and blocking time
 * slower by 30% then fails only 71 to 76%).
 *
 * An A/A run agrees: one build served from two folders on the two ports, 10 rounds, 47 times on a
 * 4-core machine. One pass found blocking time slower once against each side and first rows twice
 * against one (1.9 and 0.7 a side are expected from shuffling those runs' loads). None of the 40
 * runs made with two passes failed.
 */
const SIGNIFICANCE = 0.05;

/** `head` against `base` on one metric, over the loads of one pass. */
type Comparison = {
  base: number;
  head: number;
  delta: number;
  relative: number;
  /** One-sided Mann-Whitney p of `head` being this much slower by chance. */
  p: number;
  /** Slower by more than both thresholds, and significantly. */
  slower: boolean;
};

function compareMetric(
  runs: Record<string, Run[]>,
  key: Metric,
  [baseLabel, headLabel]: [string, string],
  options: Pick<Options, 'maxRegression' | 'minDeltaMs'>,
): Comparison | null {
  const baseValues = valuesOf(runs[baseLabel], key);
  const headValues = valuesOf(runs[headLabel], key);
  if (baseValues.length === 0 || headValues.length === 0) {
    return null;
  }
  const base = median(baseValues);
  const head = median(headValues);
  const delta = head - base;
  const relative = base ? delta / base : 0;
  const p = pHeadLarger(baseValues, headValues);
  return {
    base,
    head,
    delta,
    relative,
    p,
    slower: relative > options.maxRegression && delta > options.minDeltaMs && p < SIGNIFICANCE,
  };
}

/** The gated metrics a pass finds slower. */
function slowerMetrics(runs: Record<string, Run[]>, options: Options): Metric[] {
  const { compare } = options;
  if (!compare) {
    return [];
  }
  return METRICS.filter(
    ({ key, gated }) => gated && compareMetric(runs, key, compare, options)?.slower,
  ).map(({ key }) => key);
}

function formatChange({ delta, relative }: Comparison, unit: string): string {
  return `${delta >= 0 ? '+' : ''}${format(delta, unit)} (${(relative * 100).toFixed(0)}%)`;
}

function format(value: number | null, unit: string): string {
  if (value === null) {
    return '–';
  }
  const rounded = unit === 'MB' ? value.toFixed(1) : Math.round(value).toLocaleString('en-US');
  return unit ? `${rounded} ${unit}` : rounded;
}

/** The id of the e2e seed's business with this name. */
async function businessId(name: string): Promise<string> {
  const client = new pg.Client({ ...e2eDatabase, ssl: false });
  await client.connect();
  try {
    const { rows } = await client.query<{ id: string }>(
      `SELECT id FROM accounter_schema.financial_entities WHERE name = $1 AND type = 'business'`,
      [name],
    );
    if (rows.length !== 1) {
      throw new Error(`--business "${name}": ${rows.length} businesses have that name`);
    }
    return rows[0].id;
  } finally {
    await client.end();
  }
}

/**
 * One pass: every target loaded once per round, for `options.rounds` rounds, after a warm-up round
 * that is discarded.
 */
async function measurePass(
  browser: Browser,
  options: Options,
  { warmUp, name }: { warmUp: boolean; name: string },
): Promise<Record<string, Run[]>> {
  const runs: Record<string, Run[]> = Object.fromEntries(options.targets.map(t => [t.label, []]));
  for (let round = warmUp ? 0 : 1; round <= options.rounds; round++) {
    // Alternate the order, so neither target always runs first in a round.
    const order = round % 2 ? [...options.targets].reverse() : options.targets;
    for (const target of order) {
      const run = await measure(browser, target.url + options.path, options.cpuThrottle);
      if (round === 0) {
        continue; // warm-up: the server's caches and the OS's file cache
      }
      runs[target.label].push(run);
      console.log(
        `${name} ${round} ${target.label}: first rows ${Math.round(run.firstRowMs)} ms, ` +
          `settled ${Math.round(run.settledMs)} ms, blocking ${Math.round(run.blockingMs)} ms, ` +
          `next window ${run.nextWindowMs ?? '–'} ms`,
      );
    }
  }
  return runs;
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  if (options.path.includes('{business}')) {
    if (!options.business) {
      throw new Error('--path names {business}: pass --business');
    }
    options.path = options.path.replace('{business}', await businessId(options.business));
  }
  const browser = await chromium.launch();
  let runs: Record<string, Run[]>;
  // The second pass, when the first found a gated metric slower.
  let confirmation: Record<string, Run[]> | undefined;
  try {
    runs = await measurePass(browser, options, { warmUp: true, name: 'round' });
    const suspects = slowerMetrics(runs, options);
    if (suspects.length) {
      console.log(`\nSlower in the first pass: ${suspects.join(', ')}. Measuring again.`);
      // No warm-up: the first pass left every cache warm.
      confirmation = await measurePass(browser, options, { warmUp: false, name: 'second pass' });
    }
  } finally {
    await browser.close();
  }

  const results = Object.fromEntries(
    Object.entries(runs).map(([label, list]) => [label, medians(list)]),
  );

  const labels = options.targets.map(target => target.label);
  const lines = [
    `### ${options.name} load benchmark`,
    '',
    `Median of ${options.rounds} cold loads per build` +
      (options.cpuThrottle > 1 ? `, CPU slowed ${options.cpuThrottle}×` : '') +
      `, \`${decodeURIComponent(decodeURIComponent(options.path))}\`.`,
    '',
    `| Metric | ${labels.join(' | ')} |${options.compare ? ' Change |' : ''}`,
    `| --- | ${labels.map(() => '---:').join(' | ')} |${options.compare ? ' ---: |' : ''}`,
  ];
  const regressions: string[] = [];
  // What the first pass found slower and the second did not.
  const unconfirmed: string[] = [];
  const secondPass: string[] = [];
  for (const { key, label, unit, gated } of METRICS) {
    const cells = labels.map(name => format(results[name][key], unit));
    let change = '';
    if (options.compare) {
      const [baseLabel, headLabel] = options.compare;
      const first = compareMetric(runs, key, options.compare, options);
      if (first) {
        change = formatChange(first, unit);
        if (gated) {
          change += `, p=${first.p.toFixed(2)}`;
        }
        if (gated && first.slower) {
          const second = confirmation && compareMetric(confirmation, key, options.compare, options);
          if (second) {
            const again = `${format(second.base, unit)} → ${format(second.head, unit)}`;
            secondPass.push(
              `| ${label} | ${format(second.base, unit)} | ${format(second.head, unit)} | ` +
                `${formatChange(second, unit)}, p=${second.p.toFixed(2)}${second.slower ? ' ❌' : ''} |`,
            );
            if (second.slower) {
              change += ' ❌';
              regressions.push(
                `${label}: ${format(first.base, unit)} → ${format(first.head, unit)}, ` +
                  `then ${again}`,
              );
            } else {
              change += ' ⚠️';
              unconfirmed.push(label);
            }
          }
        }
        if (key === 'graphqlRequests') {
          // Not a timing: the same build sends the same requests, give or take a lookup that
          // races the cache. Only a count above every one of base's runs fails.
          const most = Math.max(...valuesOf(runs[baseLabel], key));
          const fewest = Math.min(...valuesOf(runs[headLabel], key));
          if (fewest > most) {
            change += ' ❌';
            regressions.push(`${label}: at most ${most} → at least ${fewest}`);
          }
        }
      }
      change = ` ${change} |`;
    }
    lines.push(`| ${label} | ${cells.join(' | ')} |${change}`);
  }
  if (options.compare) {
    const [baseLabel, headLabel] = options.compare;
    if (secondPass.length) {
      lines.push(
        '',
        `Second pass, ${options.rounds} more loads per build, for what the first found slower:`,
        '',
        `| Metric | ${baseLabel} | ${headLabel} | Change |`,
        '| --- | ---: | ---: | ---: |',
        ...secondPass,
      );
    }
    lines.push(
      '',
      regressions.length
        ? `**Slower** than \`${baseLabel}\`: ${regressions.join('; ')}.`
        : `No gated metric is slower than \`${baseLabel}\`.`,
    );
    if (unconfirmed.length) {
      lines.push(
        '',
        `⚠️ ${unconfirmed.join(', ')}: slower in the first pass and not in the second, so taken ` +
          'as noise.',
      );
    }
    lines.push(
      '',
      `A gated metric is slower when its median is slower by more than ` +
        `${options.maxRegression * 100}% and ${options.minDeltaMs} ms, and a one-sided ` +
        `Mann-Whitney test over every run puts the chance of that being noise (p) under ` +
        `${SIGNIFICANCE}. What the first pass finds slower is measured again, and fails only if ` +
        `it is slower again. GraphQL requests fail when every load of \`${headLabel}\` sent ` +
        `more than every load of \`${baseLabel}\`.`,
    );
  }
  const summary = lines.join('\n') + '\n';
  console.log('\n' + summary);

  if (options.out) {
    // `runs` is the first pass; `confirmation` the second, when there was one.
    writeFileSync(
      options.out,
      JSON.stringify({ options, medians: results, runs, confirmation }, null, 2),
    );
  }
  if (options.summary) {
    appendFileSync(options.summary, summary);
  }
  if (regressions.length) {
    process.exitCode = 1;
  }
}

await main();
