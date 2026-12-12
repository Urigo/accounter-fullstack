import { describe, expect, it } from 'vitest';
import {
  checkTarget,
  containsNumber,
  defaultWatchTargets,
  formatReport,
  normalizeText,
  runLawWatch,
  updatedSnapshot,
  type FetchedDocument,
  type Fetcher,
  type WatchTarget,
} from '../src/index.js';

const html = (body: string, status = 200): FetchedDocument => ({
  status,
  body: new TextEncoder().encode(`<!doctype html><html><body>${body}</body></html>`),
  contentType: 'text/html; charset=utf-8',
});
const pdf = (text: string): FetchedDocument => ({
  status: 200,
  body: new TextEncoder().encode(`%PDF-1.7\n${text}`),
  contentType: 'application/pdf',
});
const fetcherOf =
  (pages: Record<string, FetchedDocument>): Fetcher =>
  async url =>
    pages[url] ?? html('<h1>Not found</h1>', 404);

const page = (
  expect: WatchTarget['expect'] = [],
  extra: Partial<WatchTarget> = {},
): WatchTarget => ({
  id: 'p',
  title: 'A page',
  url: 'https://example.gov.il/page',
  kind: 'page',
  expect,
  ...extra,
});

describe('text helpers', () => {
  it('extracts visible text without separators, entities, scripts or styles', () => {
    expect(
      normalizeText(
        '<p>תקרה:&nbsp;51,910 ש&quot;ח</p><script>var x = 1;</script><style>p{}</style>  <b>7.60%</b>',
      ),
    ).toBe('תקרה: 51910 ש"ח 7.60%');
    expect(normalizeText('1,234,567 and 12,34')).toBe('1234567 and 12,34');
  });

  it('finds whole numbers only', () => {
    expect(containsNumber('up to 7703 a month', 7703)).toBe(true);
    expect(containsNumber('up to 17703 a month', 7703)).toBe(false);
    expect(containsNumber('7703.5', 7703)).toBe(false);
    expect(containsNumber('rate 7.60%', 7.6)).toBe(true);
    expect(containsNumber('rate 7.65%', 7.6)).toBe(false);
    expect(containsNumber('7703.00', 7703)).toBe(true);
    expect(containsNumber('rate 4.27%', 4.27)).toBe(true);
  });
});

describe('checkTarget', () => {
  it('ok when every expected value is on the page', async () => {
    const r = await checkTarget(
      page([
        { label: 'band', value: 7703 },
        { label: 'max', value: 51910 },
      ]),
      fetcherOf({ 'https://example.gov.il/page': html('<td>7,703</td><td>51,910</td>') }),
    );
    expect(r.status).toBe('ok');
    expect(r.missing).toEqual([]);
  });

  it('reports values that are gone', async () => {
    const r = await checkTarget(
      page([
        { label: 'band', value: 7703 },
        { label: 'max', value: 51910 },
      ]),
      fetcherOf({ 'https://example.gov.il/page': html('<td>7,900</td><td>51,910</td>') }),
    );
    expect(r.status).toBe('missing-values');
    expect(r.missing).toEqual([{ label: 'band', value: 7703 }]);
  });

  it('reports a new publication marker', async () => {
    const r = await checkTarget(
      page([], { newPublicationMarkers: ['לשנת 2027'] }),
      fetcherOf({ 'https://example.gov.il/page': html('<a>שינוי בתשלום דמי ביטוח לשנת 2027</a>') }),
    );
    expect(r.status).toBe('new-publication');
    expect(r.markersFound).toEqual(['לשנת 2027']);
  });

  it('restricts the check to a section', async () => {
    const target = page([{ label: 'x', value: 100 }], { section: { start: 'START', end: 'END' } });
    const fetcher = fetcherOf({
      'https://example.gov.il/page': html('100 START nothing here END'),
    });
    expect((await checkTarget(target, fetcher)).status).toBe('missing-values');
  });

  it('hashes documents: baseline, unchanged, changed', async () => {
    const target = page([], { hash: true, url: 'https://example.gov.il/doc.pdf' });
    const first = await checkTarget(target, fetcherOf({ [target.url]: pdf('version 1') }));
    expect(first.status).toBe('baseline');
    const snapshot = { p: { hash: first.hash!, checkedAt: '2026-01-01T00:00:00.000Z' } };
    expect(
      (await checkTarget(target, fetcherOf({ [target.url]: pdf('version 1') }), snapshot)).status,
    ).toBe('ok');
    const changed = await checkTarget(
      target,
      fetcherOf({ [target.url]: pdf('version 2') }),
      snapshot,
    );
    expect(changed.status).toBe('changed');
    expect(changed.previousHash).toBe(first.hash);
  });

  it('a document that should not exist yet: absent is fine, present is a new publication', async () => {
    const target: WatchTarget = {
      id: 'next',
      title: 'Next year',
      url: 'https://example.gov.il/2027.pdf',
      kind: 'appears',
    };
    expect((await checkTarget(target, fetcherOf({}))).status).toBe('ok');
    expect((await checkTarget(target, fetcherOf({ [target.url]: pdf('2027') }))).status).toBe(
      'new-publication',
    );
    // a soft 404 page
    expect(
      (await checkTarget(target, fetcherOf({ [target.url]: html('<h1>הדף לא נמצא - 404</h1>') })))
        .status,
    ).toBe('ok');
  });

  it('fetch failures are errors, not changes', async () => {
    const failing: Fetcher = async () => {
      throw new Error('network down');
    };
    expect(await checkTarget(page(), failing)).toMatchObject({
      status: 'error',
      error: 'network down',
    });
    expect(
      await checkTarget(page(), fetcherOf({ 'https://example.gov.il/page': html('oops', 503) })),
    ).toMatchObject({
      status: 'error',
      error: 'HTTP 503',
    });
  });
});

describe('runLawWatch', () => {
  it('summarises, formats and updates the snapshot', async () => {
    const targets: WatchTarget[] = [
      page([{ label: 'band', value: 7703 }], { id: 'a', url: 'https://example.gov.il/a' }),
      page([{ label: 'max', value: 51910 }], { id: 'b', url: 'https://example.gov.il/b' }),
      page([], { id: 'c', url: 'https://example.gov.il/c.pdf', hash: true }),
      page([], { id: 'd', url: 'https://example.gov.il/d' }),
    ];
    const report = await runLawWatch({
      targets,
      now: new Date('2026-12-07T06:00:00Z'),
      fetcher: fetcherOf({
        'https://example.gov.il/a': html('7,703'),
        'https://example.gov.il/b': html('52,000'),
        'https://example.gov.il/c.pdf': pdf('x'),
      }),
    });
    expect(report.results.map(r => r.status)).toEqual([
      'ok',
      'missing-values',
      'baseline',
      'error',
    ]);
    expect(report.changed).toBe(true);
    expect(report.errors).toBe(1);
    const md = formatReport(report);
    expect(md).toContain('# Israeli payroll law watch, 2026-12-07');
    expect(md).toContain(
      '| [A page](https://example.gov.il/b) | values not found | max 51910 not found |',
    );
    expect(md).toContain('1 source(s) could not be fetched');

    const snap = updatedSnapshot(report, {});
    expect(Object.keys(snap)).toEqual(['c']);
    const old = { c: { hash: 'old', checkedAt: '2026-01-01T00:00:00.000Z' } };
    expect(updatedSnapshot(report, old, { baselinesOnly: true }).c!.hash).toBe('old');
    expect(updatedSnapshot(report, old).c!.hash).toBe(report.results[2]!.hash);
  });

  it('no change when everything matches', async () => {
    const report = await runLawWatch({
      targets: [page([{ label: 'band', value: 7703 }])],
      fetcher: fetcherOf({ 'https://example.gov.il/page': html('7703') }),
    });
    expect(report.changed).toBe(false);
    expect(formatReport(report)).toContain('Every source still matches the rules.');
  });
});

describe('default targets', () => {
  const targets = defaultWatchTargets();

  it('watch the official sources with values from the latest rules year', () => {
    expect(new Set(targets.map(t => t.id)).size).toBe(targets.length);
    for (const t of targets) expect(t.url).toMatch(/^https:\/\//);
    const rates = targets.find(t => t.id === 'btl-rates-page')!;
    expect(rates.expect!.map(e => e.value)).toEqual(
      expect.arrayContaining([7703, 51910, 4.27, 12.17]),
    );
    const brackets = targets.find(t => t.id === 'kz-tax-brackets')!;
    expect(brackets.expect!.map(e => e.value)).toEqual([7010, 10060, 19000, 25100, 46690]);
    // as Kol Zchut prints them: 7% of 9,700 and 7.5% of 34,423
    expect(targets.find(t => t.id === 'kz-45a')!.expect!.map(e => e.value)).toEqual([679, 8148]);
    expect(
      targets.find(t => t.id === 'kz-employer-pension-exemption')!.expect!.map(e => e.value),
    ).toEqual([2582]);
  });

  it('look for next year’s circular and booklet', () => {
    const next = targets.filter(t => t.kind === 'appears');
    expect(next.map(t => t.id)).toEqual(['btl-circular-next-year', 'ita-booklet-next-year']);
    expect(next.every(t => t.url.includes('2027'))).toBe(true);
    expect(targets.find(t => t.id === 'btl-circulars-index')!.newPublicationMarkers).toContain(
      'לשנת 2027',
    );
  });

  it('run fully offline with an injected fetcher', async () => {
    const report = await runLawWatch({ targets, fetcher: fetcherOf({}) });
    expect(report.results.filter(r => r.status === 'error').length).toBe(
      targets.filter(t => t.kind === 'page').length,
    );
    expect(report.changed).toBe(false);
  });
});
