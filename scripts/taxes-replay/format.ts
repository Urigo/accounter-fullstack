import {
  DIFFERENT,
  type ComparisonStatus,
  type Difference,
  type Meta,
  type ReportComparison,
  type Scalar,
} from './types.js';

/** What a replay prints and the page it writes, both from the same comparison. */

export type ReportTitles = { key: string; title: string; frequency: 'monthly' | 'yearly' }[];

export const STATUS_LABELS: Record<ComparisonStatus, string> = {
  unchanged: 'unchanged',
  changed: 'changed',
  broken: 'fails on head',
  fixed: 'fails on base only',
  error_changed: 'fails on both, differently',
  failing: 'fails on both, the same way',
  only_base: 'only on base',
  only_head: 'only on head',
  unavailable: 'on neither',
};

/** The order statuses are listed in: what needs a look first. */
const STATUS_ORDER: ComparisonStatus[] = [
  'changed',
  'broken',
  'fixed',
  'error_changed',
  'only_base',
  'only_head',
  'failing',
  'unavailable',
  'unchanged',
];

export function formatValue(value: Scalar | undefined, maxLength = 140): string {
  if (value === undefined) {
    return '';
  }
  if (value === null) {
    return 'null';
  }
  if (typeof value === 'number') {
    return value.toLocaleString('en-US', {
      minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
      maximumFractionDigits: 6,
    });
  }
  const text = String(value);
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

export function formatDelta(delta: number | null): string {
  return delta === null ? '' : `${delta > 0 ? '+' : ''}${formatValue(delta)}`;
}

export function formatDifference(difference: Difference, maxLength = 140): string {
  const path = difference.path || '(whole report)';
  if (difference.kind === 'only_base') {
    return `${path}  only on base: ${formatValue(difference.base, maxLength)}`;
  }
  if (difference.kind === 'only_head') {
    return `${path}  only on head: ${formatValue(difference.head, maxLength)}`;
  }
  const delta = difference.delta === null ? '' : `  (${formatDelta(difference.delta)})`;
  return `${path}  base ${formatValue(difference.base, maxLength)}  head ${formatValue(difference.head, maxLength)}${delta}`;
}

export type Summary = {
  reports: number;
  different: number;
  byStatus: Partial<Record<ComparisonStatus, number>>;
  byReport: Record<string, Partial<Record<ComparisonStatus, number>>>;
};

export function summarizeComparisons(comparisons: ReportComparison[]): Summary {
  const summary: Summary = {
    reports: comparisons.length,
    different: 0,
    byStatus: {},
    byReport: {},
  };
  for (const { status, report } of comparisons) {
    summary.byStatus[status] = (summary.byStatus[status] ?? 0) + 1;
    const counts = (summary.byReport[report] ??= {});
    counts[status] = (counts[status] ?? 0) + 1;
    if (DIFFERENT.has(status)) {
      summary.different += 1;
    }
  }
  return summary;
}

function statusCounts(comparisons: ReportComparison[]): string {
  const counts = new Map<ComparisonStatus, number>();
  for (const { status } of comparisons) {
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }
  if (counts.size === 1) {
    return STATUS_LABELS[comparisons[0].status];
  }
  return STATUS_ORDER.filter(status => counts.has(status))
    .map(status => `${counts.get(status)} ${STATUS_LABELS[status]}`)
    .join(', ');
}

/** The message a period's status line carries, when its status is about an error or a missing API. */
function statusDetail(comparison: ReportComparison): string {
  switch (comparison.status) {
    case 'broken':
      return `head: ${comparison.headMessage}`;
    case 'fixed':
      return `base: ${comparison.baseMessage}`;
    case 'error_changed':
      return `base: ${comparison.baseMessage} / head: ${comparison.headMessage}`;
    case 'failing':
      return String(comparison.baseMessage);
    default:
      return '';
  }
}

/** An error that lists what to fix, one problem a line, stays under the period it is about. */
const indentAfterFirstLine = (text: string) => text.replaceAll('\n', '\n      ');

type Grouped = {
  owner: { id: string; name: string };
  reports: { key: string; title: string; unit: string; periods: ReportComparison[] }[];
}[];

function group(meta: Meta, titles: ReportTitles, comparisons: ReportComparison[]): Grouped {
  return meta.owners.map(owner => ({
    owner,
    reports: titles
      .map(({ key, title, frequency }) => ({
        key,
        title,
        unit: frequency === 'monthly' ? 'month' : 'year',
        periods: comparisons
          .filter(comparison => comparison.ownerId === owner.id && comparison.report === key)
          .sort((a, b) => a.period.localeCompare(b.period)),
      }))
      .filter(report => report.periods.length > 0),
  }));
}

const plural = (count: number, unit: string) => `${count} ${unit}${count === 1 ? '' : 's'}`;

/** Fields one side's API lacks, once per report: they are the same for every period. */
function fieldNotes(periods: ReportComparison[]): string[] {
  const onlyBase = new Set(periods.flatMap(period => period.fieldsOnlyInBase));
  const onlyHead = new Set(periods.flatMap(period => period.fieldsOnlyInHead));
  return [
    ...(onlyBase.size ? [`fields only on base (not compared): ${[...onlyBase].join(', ')}`] : []),
    ...(onlyHead.size ? [`fields only on head (not compared): ${[...onlyHead].join(', ')}`] : []),
  ];
}

export function renderText(
  meta: Meta,
  titles: ReportTitles,
  comparisons: ReportComparison[],
  options: { maxLines: number },
): string {
  const out: string[] = [
    `Tax reports of ${meta.source}`,
    `  base  ${meta.base.ref}  ${meta.base.commit.slice(0, 10)}`,
    `  head  ${meta.head.ref}  ${meta.head.commit.slice(0, 10)}`,
  ];
  for (const { owner, reports } of group(meta, titles, comparisons)) {
    out.push('', `${owner.name} (${owner.id.slice(0, 8)})`);
    const width = Math.max(...reports.map(report => report.title.length));
    for (const report of reports) {
      out.push(
        `  ${report.title.padEnd(width)}  ${plural(report.periods.length, report.unit).padEnd(10)}  ${statusCounts(report.periods)}`,
      );
      for (const note of fieldNotes(report.periods)) {
        out.push(`    ${note}`);
      }
      // Periods that fail the same way on both sides say so once, not once a period.
      const failing = new Map<string, string[]>();
      for (const period of report.periods) {
        if (period.status === 'failing') {
          const message = statusDetail(period);
          failing.set(message, [...(failing.get(message) ?? []), period.period]);
        }
      }
      for (const [message, periods] of failing) {
        out.push(indentAfterFirstLine(`    fails on both (${periods.join(', ')}): ${message}`));
      }
      for (const period of report.periods) {
        if (!DIFFERENT.has(period.status)) {
          continue;
        }
        const detail = statusDetail(period);
        const lines =
          period.status === 'changed' ? ` (${plural(period.differences.length, 'line')})` : '';
        out.push(
          indentAfterFirstLine(
            `    ${period.period}  ${STATUS_LABELS[period.status]}${lines}${detail ? `: ${detail}` : ''}`,
          ),
        );
        for (const difference of period.differences.slice(0, options.maxLines)) {
          out.push(`      ${formatDifference(difference)}`);
        }
        if (period.differences.length > options.maxLines) {
          out.push(
            `      … and ${period.differences.length - options.maxLines} more (see diff.json)`,
          );
        }
      }
    }
  }
  const summary = summarizeComparisons(comparisons);
  out.push(
    '',
    summary.different
      ? `${summary.different} of ${plural(summary.reports, 'report')} differ.`
      : `No differences in ${plural(summary.reports, 'report')}.`,
  );
  return out.join('\n');
}

const escape = (value: unknown) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

function differenceRow(difference: Difference): string {
  const numeric = typeof (difference.base ?? difference.head) === 'number' ? ' class="n"' : '';
  return `<tr class="${difference.kind}">
    <td><code>${escape(difference.path || '(whole report)')}</code></td>
    <td${numeric}>${difference.kind === 'only_head' ? '<span class="muted">—</span>' : escape(formatValue(difference.base, 400))}</td>
    <td${numeric}>${difference.kind === 'only_base' ? '<span class="muted">—</span>' : escape(formatValue(difference.head, 400))}</td>
    <td class="n">${escape(formatDelta(difference.delta))}</td>
  </tr>`;
}

/** One self-contained page, read locally. */
export function renderHtml(
  meta: Meta,
  titles: ReportTitles,
  comparisons: ReportComparison[],
  options: { maxLines: number },
): string {
  const summary = summarizeComparisons(comparisons);
  const sections = group(meta, titles, comparisons)
    .map(({ owner, reports }) => {
      const blocks = reports
        .map(report => {
          const notes = fieldNotes(report.periods)
            .map(note => `<p class="muted">${escape(note)}</p>`)
            .join('');
          const periods = report.periods
            .filter(period => period.status !== 'unchanged' && period.status !== 'unavailable')
            .map(period => {
              const detail = statusDetail(period);
              const shown = period.differences.slice(0, options.maxLines);
              const more = period.differences.length - shown.length;
              const table = shown.length
                ? `<table><thead><tr><th>Line</th><th>Base</th><th>Head</th><th>Difference</th></tr></thead>
                   <tbody>${shown.map(differenceRow).join('')}</tbody></table>
                   ${more > 0 ? `<p class="muted">… and ${more} more lines, in diff.json</p>` : ''}`
                : '';
              return `<details ${DIFFERENT.has(period.status) ? 'open' : ''}>
                <summary><b>${escape(period.period)}</b>
                  <span class="status ${period.status}">${escape(STATUS_LABELS[period.status])}</span>
                  ${period.differences.length ? `<span class="muted">${plural(period.differences.length, 'line')}</span>` : ''}
                  ${detail ? `<span class="muted">${escape(detail)}</span>` : ''}
                </summary>${table}</details>`;
            })
            .join('');
          return `<section>
            <h3>${escape(report.title)}
              <span class="muted">${plural(report.periods.length, report.unit)}: ${escape(statusCounts(report.periods))}</span>
            </h3>${notes}${periods}</section>`;
        })
        .join('');
      return `<h2>${escape(owner.name)} <code class="muted">${escape(owner.id)}</code></h2>${blocks}`;
    })
    .join('');
  const side = (label: string, value: Meta['base']) =>
    `<tr><th>${label}</th><td><code>${escape(value.ref)}</code></td><td><code>${escape(value.commit.slice(0, 10))}</code></td><td>${Math.round(value.seconds)} s</td></tr>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Tax reports replay: ${escape(meta.source)}</title>
<style>
  body { font: 14px/1.45 system-ui, sans-serif; margin: 2rem auto; max-width: 1200px; padding: 0 1rem; color: #1a1a1a; }
  h2 { margin-top: 2.5rem; border-bottom: 1px solid #ddd; padding-bottom: .3rem; }
  h3 { margin: 1.4rem 0 .4rem; }
  h3 .muted { font-weight: normal; font-size: 13px; margin-left: .5rem; }
  table { border-collapse: collapse; margin: .5rem 0 1rem; }
  th, td { border: 1px solid #ddd; padding: .2rem .5rem; text-align: left; vertical-align: top; }
  td.n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  tr.only_base td { background: #fdecea; } tr.only_head td { background: #e9f6ec; }
  .muted { color: #777; } code { font-size: 12px; }
  summary .muted { white-space: pre-line; }
  details { margin: .3rem 0 .3rem 1rem; } summary { cursor: pointer; }
  .status { border-radius: 3px; padding: 0 .4rem; background: #eee; font-size: 12px; }
  .status.changed, .status.broken, .status.error_changed, .status.only_base { background: #fbd5d0; }
  .status.fixed, .status.only_head { background: #cfead6; }
</style></head><body>
<h1>Tax reports replay</h1>
<p>Source <code>${escape(meta.source)}</code>, ${escape(meta.generatedAt)}.
  <b>${summary.different ? `${summary.different} of ${plural(summary.reports, 'report')} differ` : `No differences in ${plural(summary.reports, 'report')}`}.</b></p>
<table>${side('base', meta.base)}${side('head', meta.head)}</table>
${sections}
</body></html>`;
}
