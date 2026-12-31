import type { WatchTarget } from './targets.js';

/** What a fetch returned. */
export interface FetchedDocument {
  status: number;
  body: Uint8Array;
  contentType?: string;
}

/** Injected so the watch runs offline in tests. */
export type Fetcher = (url: string) => Promise<FetchedDocument>;

export type WatchStatus =
  'ok' | 'changed' | 'missing-values' | 'new-publication' | 'baseline' | 'error';

export interface WatchResult {
  id: string;
  title: string;
  url: string;
  status: WatchStatus;
  /** Expected values not found on the page. */
  missing: Array<{ label: string; value: number }>;
  /** New-publication markers found. */
  markersFound: string[];
  hash?: string;
  previousHash?: string;
  error?: string;
}

export interface WatchReport {
  checkedAt: string;
  results: WatchResult[];
  /** True when anything needs a person to look: changed, missing values or a new publication. */
  changed: boolean;
  errors: number;
}

/** Stored hashes, by target id. */
export type WatchSnapshot = Record<string, { hash: string; checkedAt: string }>;

export const defaultFetcher: Fetcher = async url => {
  const res = await fetch(url, {
    redirect: 'follow',
    headers: {
      'user-agent': 'israeli-payroll-law-watch (+https://github.com/Urigo/accounter-fullstack)',
    },
  });
  return {
    status: res.status,
    body: new Uint8Array(await res.arrayBuffer()),
    contentType: res.headers.get('content-type') ?? undefined,
  };
};

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/** Visible text of an HTML page, whitespace collapsed, thousands separators removed from numbers. */
export function normalizeText(raw: string): string {
  return raw
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&([a-z]+);/gi, (m, n: string) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/(\d),(?=\d{3}(?!\d))/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A pattern that finds a number written as 7703, 7,703, 7703.00, 7.6 or 7.60. */
export function numberPattern(value: number): RegExp {
  const [int, dec = ''] = String(Number(value.toFixed(6))).split('.');
  const decimals = dec.replace(/0+$/, '');
  const body = decimals ? `${int}\\.${decimals}0*` : `${int}(?:\\.0+)?`;
  return new RegExp(`(?<![\\d.])${body}(?!\\.?\\d)`);
}

export function containsNumber(text: string, value: number): boolean {
  return numberPattern(value).test(text);
}

function section(text: string, s?: WatchTarget['section']): string {
  if (!s) return text;
  const start = text.indexOf(s.start);
  if (start < 0) return text;
  const end = s.end ? text.indexOf(s.end, start + s.start.length) : -1;
  return text.slice(start, end < 0 ? undefined : end);
}

export async function sha256(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    bytes as Parameters<typeof globalThis.crypto.subtle.digest>[1],
  );
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function isPdf(doc: FetchedDocument): boolean {
  return (
    (doc.contentType ?? '').includes('pdf') ||
    new TextDecoder().decode(doc.body.slice(0, 5)) === '%PDF-'
  );
}

export async function checkTarget(
  target: WatchTarget,
  fetcher: Fetcher,
  snapshot: WatchSnapshot = {},
): Promise<WatchResult> {
  const base: WatchResult = {
    id: target.id,
    title: target.title,
    url: target.url,
    status: 'ok',
    missing: [],
    markersFound: [],
  };
  let doc: FetchedDocument;
  try {
    doc = await fetcher(target.url);
  } catch (error) {
    return { ...base, status: 'error', error: (error as Error).message };
  }
  if (target.kind === 'appears') {
    if (
      doc.status === 200 &&
      doc.body.length > 0 &&
      (isPdf(doc) || !/not found|404/i.test(new TextDecoder().decode(doc.body.slice(0, 2000))))
    ) {
      return { ...base, status: 'new-publication', markersFound: ['document exists'] };
    }
    return base;
  }
  if (doc.status < 200 || doc.status >= 300) {
    return { ...base, status: 'error', error: `HTTP ${doc.status}` };
  }
  const result = { ...base };
  if (isPdf(doc)) {
    if (target.hash) result.hash = await sha256(doc.body);
  } else {
    const text = section(normalizeText(new TextDecoder().decode(doc.body)), target.section);
    result.missing = (target.expect ?? []).filter(e => !containsNumber(text, e.value));
    result.markersFound = (target.newPublicationMarkers ?? []).filter(m => text.includes(m));
    if (target.hash) result.hash = await sha256(text);
  }
  const previous = snapshot[target.id]?.hash;
  if (result.hash && previous) result.previousHash = previous;
  if (result.markersFound.length) result.status = 'new-publication';
  else if (result.missing.length) result.status = 'missing-values';
  else if (result.hash && previous && previous !== result.hash) result.status = 'changed';
  else if (result.hash && !previous) result.status = 'baseline';
  return result;
}

/** Checks every target; network access only through `fetcher`. */
export async function runLawWatch(input: {
  targets: WatchTarget[];
  fetcher?: Fetcher;
  snapshot?: WatchSnapshot;
  now?: Date;
}): Promise<WatchReport> {
  const fetcher = input.fetcher ?? defaultFetcher;
  const results: WatchResult[] = [];
  for (const t of input.targets) results.push(await checkTarget(t, fetcher, input.snapshot));
  return {
    checkedAt: (input.now ?? new Date()).toISOString(),
    results,
    changed: results.some(
      r =>
        r.status === 'changed' || r.status === 'missing-values' || r.status === 'new-publication',
    ),
    errors: results.filter(r => r.status === 'error').length,
  };
}

/**
 * The snapshot after a run. By default every new hash replaces the stored one (a person reviewed the
 * changes); with `baselinesOnly` only targets seen for the first time are added, so a changed
 * document keeps being reported until someone acknowledges it. Targets that failed keep their hash.
 */
export function updatedSnapshot(
  report: WatchReport,
  previous: WatchSnapshot = {},
  options: { baselinesOnly?: boolean } = {},
): WatchSnapshot {
  const next: WatchSnapshot = { ...previous };
  for (const r of report.results) {
    if (!r.hash) continue;
    if (options.baselinesOnly && previous[r.id]) continue;
    next[r.id] = { hash: r.hash, checkedAt: report.checkedAt };
  }
  return next;
}

const STATUS_TEXT: Record<WatchStatus, string> = {
  ok: 'no change',
  baseline: 'first check (hash recorded)',
  changed: 'document changed',
  'missing-values': 'values not found',
  'new-publication': 'new publication',
  error: 'could not check',
};

/** A Markdown report, for the GitHub issue the workflow opens. */
export function formatReport(report: WatchReport): string {
  const lines = [
    `# Israeli payroll law watch, ${report.checkedAt.slice(0, 10)}`,
    '',
    report.changed
      ? 'Some sources no longer match the rules in `@accounter/israeli-payroll`. Check each one below, update `src/rules/years/` (and `RULES_VERSION`) if the law changed, then refresh the snapshot with `yarn workspace @accounter/israeli-payroll law-watch --update`.'
      : 'Every source still matches the rules.',
    '',
    '| Source | Status | Details |',
    '| --- | --- | --- |',
  ];
  for (const r of report.results) {
    const details = [
      ...r.missing.map(m => `${m.label} ${m.value} not found`),
      ...r.markersFound.map(m => `found "${m}"`),
      ...(r.status === 'changed' ? ['content hash changed'] : []),
      ...(r.error ? [r.error] : []),
    ].join('; ');
    lines.push(
      `| [${r.title.replace(/\|/g, '/')}](${r.url}) | ${STATUS_TEXT[r.status]} | ${details || '-'} |`,
    );
  }
  if (report.errors) {
    lines.push(
      '',
      `${report.errors} source(s) could not be fetched; they are not counted as changes.`,
    );
  }
  return lines.join('\n') + '\n';
}
