import type { ReactElement } from 'react';
import { needsLedgerAttention } from '../../lib/change-kinds.js';
import { formatDuration, formatMoment, joinWords, plural } from '../../lib/format.js';
import { countNewTransactions } from '../../lib/rows.js';
import type { TaskState } from '../../lib/ws.js';
import { Card } from '../accounter.js';
import { Banner } from '../honeycomb.js';

type BusinessCount = { id: string; name: string; count: number };

/** New transactions by business, over all the sources, the largest first. */
function countByBusiness(states: readonly TaskState[]): BusinessCount[] {
  const counts = new Map<string, BusinessCount>();
  for (const state of states) {
    for (const { id, name } of state.businesses ?? []) {
      const entry = counts.get(id) ?? { id, name, count: 0 };
      entry.count += countNewTransactions(state, id);
      counts.set(id, entry);
    }
  }
  return [...counts.values()].toSorted((a, b) => b.count - a.count);
}

const sum = (numbers: readonly number[]) => numbers.reduce((total, n) => total + n, 0);

/** The outcome of what is on the screen: how much is new and where it went, then what needs a look. */
export function RunSummary({
  results,
  finished,
}: {
  results: readonly { name: string; state: TaskState }[];
  finished: { at: number; durationMs: number };
}): ReactElement {
  const states = results.map(({ state }) => state);
  const count = sum(states.map(state => countNewTransactions(state)));
  const changed = states.flatMap(state => state.changedTransactions ?? []);
  const known = sum(states.map(state => state.skipped ?? 0));
  const attention = changed.filter(needsLedgerAttention).length;
  const businesses = countByBusiness(states);
  const receiving = businesses.filter(b => b.count > 0);
  const unfinished = results.filter(({ state }) => state.status !== 'done');

  const facts = [
    `Finished ${formatMoment(finished.at)}, after ${formatDuration(finished.durationMs)}`,
    changed.length > 0 && `${plural(changed.length, 'row')} changed by the bank`,
    known > 0 && `${known.toLocaleString('en-US')} already in Accounter`,
  ].filter(fact => fact !== false);

  return (
    <section aria-label="Run summary" className="space-y-3">
      <Card className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-hc-lg px-5 py-4">
        <span className="font-hc-serif text-6xl leading-none tabular-nums text-hc-fg">
          {count.toLocaleString('en-US')}
        </span>
        <div className="min-w-0 flex-1 basis-72">
          <p className="hc-voice-lede text-hc-fg-2">
            new {count === 1 ? 'transaction' : 'transactions'}
            {receiving.length === 1 && <> in {receiving[0]!.name}</>}
            {receiving.length > 1 && (
              <>
                : {joinWords(receiving.map(b => `${b.count.toLocaleString('en-US')} in ${b.name}`))}
              </>
            )}
          </p>
          <p className="mt-1 text-sm text-hc-fg-3">{facts.join(' · ')}</p>
        </div>
      </Card>
      {unfinished.length > 0 && (
        <Banner
          tone="danger"
          role="alert"
          title={`${plural(unfinished.length, 'source')} did not finish: ${joinWords(unfinished.map(({ name }) => name))}`}
        >
          {unfinished.length === 1 ? 'It says why below.' : 'Each says why below.'}
        </Banner>
      )}
      {attention > 0 && (
        <Banner
          tone="danger"
          title={`${plural(attention, 'value date')} changed after the ledger was made`}
        >
          {attention === 1 ? 'It is' : 'They are'} listed first under “Changed by the bank”, with a
          link to the charge.
        </Banner>
      )}
    </section>
  );
}
