import type { ChangeKind, ChargeChange, Comparison, ParityMismatch } from './compare.js';
import { CHANGE_KINDS } from './compare.js';
import type { ChargeFacts, NormalizedRecord } from './types.js';

/** The report a replay writes: one self-contained HTML page, read locally. */

export const KIND_LABELS: Record<ChangeKind, string> = {
  ledger_broken: 'Ledger no longer generates',
  ledger_fixed: 'Ledger generates now',
  ledger_error_changed: 'Still fails, with another error',
  unbalanced_now: 'Ledger unbalanced now',
  balanced_now: 'Ledger balanced now',
  records_changed: 'Ledger records changed',
  ledger_errors_changed: 'Ledger errors changed',
  missing_info_added: 'Newly flagged as missing info',
  missing_info_cleared: 'No longer flagged as missing info',
  records_text_changed: 'Only descriptions or references changed',
};

export type ReportContext = {
  source: string;
  base: { ref: string; commit: string; restarts: number; seconds: number };
  head: { ref: string; commit: string; restarts: number; seconds: number };
  generatedAt: string;
  owners: string[];
  charges: number;
  appUrl: string;
  samplesPerKind: number;
  entityNames: Map<string, string>;
  facts: Map<string, ChargeFacts>;
  /** charges whose stored ledger differs from what the base generates: drift, not this change */
  drift: string[];
};

const escape = (value: unknown) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const money = (value: number | null) =>
  value === null
    ? ''
    : value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function entity(ctx: ReportContext, id: string | null): string {
  if (!id) {
    return '';
  }
  return escape(ctx.entityNames.get(id) ?? id.slice(0, 8));
}

function chargeLink(ctx: ReportContext, id: string): string {
  return `<a href="${escape(ctx.appUrl)}/charges/${escape(id)}" target="_blank"><code>${escape(id.slice(0, 8))}</code></a>`;
}

function recordRows(ctx: ReportContext, records: NormalizedRecord[], sign: '+' | '−'): string {
  return records
    .map(
      record => `<tr class="${sign === '+' ? 'added' : 'removed'}">
        <td>${sign}</td><td>${escape(record.invoiceDate)}</td><td>${escape(record.valueDate)}</td>
        <td>${entity(ctx, record.debit1)}${record.debit2 ? `<br>${entity(ctx, record.debit2)}` : ''}</td>
        <td class="n">${money(record.debitLocal1)}${record.debit2 ? `<br>${money(record.debitLocal2)}` : ''}</td>
        <td>${entity(ctx, record.credit1)}${record.credit2 ? `<br>${entity(ctx, record.credit2)}` : ''}</td>
        <td class="n">${money(record.creditLocal1)}${record.credit2 ? `<br>${money(record.creditLocal2)}` : ''}</td>
        <td>${escape(record.currency)}</td>
        <td class="n">${money(record.debitForeign1 ?? record.creditForeign1)}</td>
        <td class="muted">${escape(record.description)}</td>
      </tr>`,
    )
    .join('');
}

function outcomeLine(outcome: ChargeChange['base']): string {
  if (outcome.status !== 'ok') {
    return `<span class="bad">${escape(outcome.status)}: ${escape(outcome.message)}</span>`;
  }
  const parts = [
    outcome.isBalanced === false ? '<span class="bad">unbalanced</span>' : 'balanced',
    `${outcome.records.length} records`,
  ];
  if (outcome.ledgerErrors.length) {
    parts.push(`<span class="bad">errors: ${outcome.ledgerErrors.map(escape).join('; ')}</span>`);
  }
  parts.push(
    `missing: ${outcome.missingInfo?.length ? outcome.missingInfo.join(', ') : 'nothing'}`,
  );
  return parts.join(' · ');
}

function changeCard(ctx: ReportContext, change: ChargeChange): string {
  const facts = ctx.facts.get(change.chargeId);
  const locked = facts?.lockedInSource ? '<span class="tag locked">locked in source</span>' : '';
  const missing = [
    ...change.missingInfoAdded.map(reason => `<span class="tag bad">+${escape(reason)}</span>`),
    ...change.missingInfoCleared.map(reason => `<span class="tag good">−${escape(reason)}</span>`),
  ].join(' ');
  const records =
    change.recordsAdded.length || change.recordsRemoved.length
      ? `<table class="records"><tr><th></th><th>Invoice</th><th>Value</th><th>Debit</th><th></th><th>Credit</th><th></th><th>Cur.</th><th>Foreign</th><th>Description</th></tr>
        ${recordRows(ctx, change.recordsRemoved, '−')}${recordRows(ctx, change.recordsAdded, '+')}</table>`
      : '';
  return `<details class="change"><summary>${chargeLink(ctx, change.chargeId)} ${entity(ctx, change.ownerId)}
      ${change.kinds.map(kind => `<span class="tag">${escape(KIND_LABELS[kind])}</span>`).join(' ')} ${locked} ${missing}</summary>
    <div class="body">
      <div><b>Base</b> ${outcomeLine(change.base)}</div>
      <div><b>Head</b> ${outcomeLine(change.head)}</div>
      ${facts ? `<div class="muted">${escape(facts.type ?? 'inferred type')} · documents: ${escape(facts.documents.map(d => `${d.type} ${d.currency ?? ''}`).join(', ') || 'none')} · transactions: ${facts.transactions.length} · misc expenses: ${facts.miscExpenses}</div>` : ''}
      ${records}
    </div></details>`;
}

function parityTable(ctx: ReportContext, label: string, mismatches: ParityMismatch[] | null) {
  if (mismatches === null) {
    return `<p><b>${escape(label)}:</b> this version has no missing-info filter in its API, so there is nothing to compare.</p>`;
  }
  if (!mismatches.length) {
    return `<p><b>${escape(label)}:</b> <span class="good">the two agree on every charge.</span></p>`;
  }
  const byReason = new Map<string, number>();
  for (const mismatch of mismatches) {
    for (const reason of mismatch.typescriptOnly) {
      byReason.set(
        `${reason} (TypeScript only)`,
        (byReason.get(`${reason} (TypeScript only)`) ?? 0) + 1,
      );
    }
    for (const reason of mismatch.sqlOnly) {
      byReason.set(`${reason} (SQL only)`, (byReason.get(`${reason} (SQL only)`) ?? 0) + 1);
    }
  }
  return `<p><b>${escape(label)}:</b> <span class="bad">${mismatches.length} charges disagree.</span>
    ${[...byReason].map(([reason, count]) => `<span class="tag">${escape(reason)}: ${count}</span>`).join(' ')}</p>
    <details><summary>Charges</summary><table><tr><th>Charge</th><th>Owner</th><th>Only the charge page says</th><th>Only the list filter says</th></tr>
    ${mismatches
      .slice(0, 300)
      .map(
        m =>
          `<tr><td>${chargeLink(ctx, m.chargeId)}</td><td>${entity(ctx, m.ownerId)}</td><td>${escape(m.typescriptOnly.join(', '))}</td><td>${escape(m.sqlOnly.join(', '))}</td></tr>`,
      )
      .join('')}</table></details>`;
}

export function renderReport(ctx: ReportContext, comparison: Comparison): string {
  const changesByKind = new Map<ChangeKind, ChargeChange[]>();
  for (const change of comparison.changes) {
    const list = changesByKind.get(change.primary) ?? [];
    list.push(change);
    changesByKind.set(change.primary, list);
  }
  const lockedChanges = comparison.changes.filter(
    change => ctx.facts.get(change.chargeId)?.lockedInSource,
  );

  const summaryRows = CHANGE_KINDS.map(
    kind => `<tr><td>${escape(KIND_LABELS[kind])}</td><td class="n">${comparison.countsByKind[kind]}</td>
      <td class="n">${changesByKind.get(kind)?.length ?? 0}</td></tr>`,
  ).join('');

  const totals = comparison.totals
    .slice(0, 300)
    .map(
      delta => `<tr><td>${escape(delta.year)}</td><td>${entity(ctx, delta.entityId)}</td>
        <td class="n">${money(delta.base)}</td><td class="n">${money(delta.head)}</td>
        <td class="n ${delta.head - delta.base > 0 ? 'good' : 'bad'}">${money(delta.head - delta.base)}</td></tr>`,
    )
    .join('');

  const sections = CHANGE_KINDS.filter(kind => changesByKind.get(kind)?.length)
    .map(kind => {
      const list = changesByKind.get(kind)!;
      return `<h3>${escape(KIND_LABELS[kind])} <span class="muted">(${list.length})</span></h3>
        ${list
          .slice(0, ctx.samplesPerKind)
          .map(change => changeCard(ctx, change))
          .join('')}
        ${list.length > ctx.samplesPerKind ? `<p class="muted">…and ${list.length - ctx.samplesPerKind} more in changes.json.</p>` : ''}`;
    })
    .join('');

  const shapes = comparison.shapes
    .slice(0, 300)
    .map(
      shape => `<tr><td>${escape(KIND_LABELS[shape.change])}</td><td class="n">${shape.count}</td>
        <td>${escape(shape.chargeType)}</td><td>${escape(shape.documentTypes.join(', ') || '—')}</td>
        <td>${escape(shape.documentCurrencies.join(', ') || '—')}</td><td>${escape(shape.transactionCurrencies.join(', ') || '—')}</td>
        <td class="n">${shape.transactions}</td><td class="n">${shape.miscExpenses}</td><td>${escape(shape.dateSpan)}</td>
        <td>${shape.lockedInSource ? 'yes' : ''}</td></tr>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Ledger replay: ${escape(ctx.head.ref)} vs ${escape(ctx.base.ref)}</title>
<style>
  body { font: 14px/1.45 system-ui, sans-serif; margin: 24px auto; max-width: 1200px; padding: 0 16px; color: #1d1d1f; }
  h1 { font-size: 22px; margin-bottom: 4px; } h2 { margin-top: 32px; border-bottom: 1px solid #ddd; padding-bottom: 4px; }
  table { border-collapse: collapse; margin: 8px 0; } td, th { padding: 3px 8px; border-bottom: 1px solid #eee; text-align: left; vertical-align: top; }
  .n { text-align: right; font-variant-numeric: tabular-nums; } .muted { color: #777; }
  .good { color: #1a7f37; } .bad { color: #c62828; }
  .tag { display: inline-block; background: #f0f0f3; border-radius: 4px; padding: 0 6px; margin: 1px; font-size: 12px; }
  .tag.locked { background: #fff3cd; } .tag.bad { background: #fdecea; } .tag.good { background: #e6f4ea; }
  details.change { border: 1px solid #e5e5e5; border-radius: 6px; margin: 6px 0; padding: 6px 10px; }
  details.change .body { margin-top: 6px; } tr.added td { background: #f1faf3; } tr.removed td { background: #fdf2f2; }
  table.records td { font-size: 13px; } code { font-size: 12px; }
</style></head><body>
<h1>Ledger replay</h1>
<p class="muted">Source <code>${escape(ctx.source)}</code> · ${ctx.charges} charges of ${ctx.owners.length} owners · ${escape(ctx.generatedAt)}</p>
<table>
  <tr><th></th><th>Ref</th><th>Commit</th><th>Server restarts</th><th>Time</th></tr>
  <tr><td>Base</td><td>${escape(ctx.base.ref)}</td><td><code>${escape(ctx.base.commit.slice(0, 10))}</code></td><td class="n">${ctx.base.restarts}</td><td class="n">${Math.round(ctx.base.seconds)} s</td></tr>
  <tr><td>Head</td><td>${escape(ctx.head.ref)}</td><td><code>${escape(ctx.head.commit.slice(0, 10))}</code></td><td class="n">${ctx.head.restarts}</td><td class="n">${Math.round(ctx.head.seconds)} s</td></tr>
</table>
<p>Every charge's ledger was generated again by each version, as the "regenerate" button does, on its own copy of the source with no ledger lock, and each charge was then read back as the app reads it. A charge counts under every change it shows; it is listed under the first one.</p>

<h2>Summary</h2>
<table><tr><th>Change</th><th>Charges showing it</th><th>Listed under it</th></tr>${summaryRows}</table>
${comparison.onlyInBase.length || comparison.onlyInHead.length ? `<p class="bad">${comparison.onlyInBase.length} charges only the base has a result for, ${comparison.onlyInHead.length} only the head.</p>` : ''}
<p class="muted">${ctx.drift.length} charges have a stored ledger that differs from what the base generates today. That is drift in the source, not this change: those charges would change on their next regeneration either way.</p>

<h2>Effect on the books</h2>
<p>Net movement (debits less credits, in local currency) per account and year, where the two versions differ.</p>
${totals ? `<table><tr><th>Year</th><th>Account</th><th>Base</th><th>Head</th><th>Difference</th></tr>${totals}</table>` : '<p class="good">No account moves.</p>'}

<h2>Changes in locked periods</h2>
${
  lockedChanges.length
    ? `<p class="bad">${lockedChanges.length} changed charges fall in a period that was locked in the source: they are in reports already filed.</p>${lockedChanges
        .slice(0, ctx.samplesPerKind)
        .map(change => changeCard(ctx, change))
        .join('')}`
    : '<p class="good">None.</p>'
}

<h2>Charges</h2>
${sections || '<p class="good">No charge changes.</p>'}

<h2>Charge page vs. list filter</h2>
<p>What <code>validateCharge</code> reports a charge as missing, against what the All Charges missing-info filter lists it under. Each version is checked on its own.</p>
${parityTable(ctx, 'Base', comparison.parity.base)}
${parityTable(ctx, 'Head', comparison.parity.head)}

<h2>Shapes, for test cases</h2>
<p>The changed charges grouped by what they are made of, with no ids or amounts (also in <code>shapes.json</code>). Each row is a candidate test case.</p>
${shapes ? `<table><tr><th>Change</th><th>Charges</th><th>Type</th><th>Documents</th><th>Doc. currencies</th><th>Tx currencies</th><th>Tx</th><th>Misc</th><th>Date span</th><th>Locked</th></tr>${shapes}</table>` : '<p>None.</p>'}
</body></html>`;
}
