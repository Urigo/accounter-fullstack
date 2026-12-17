import { describe, expect, it } from 'vitest';
import { renderWithRouter } from '@/test-utils/render-with-router.js';
import { MoreInfo, type MoreInfoProps } from '../more-info.js';

const props = (extra: Partial<MoreInfoProps> = {}): MoreInfoProps => ({
  chargeId: 'charge-1',
  type: 'CommonCharge',
  info: {
    transactionsCount: 1,
    documentsCount: 1,
    ledgerCount: 2,
    miscExpensesCount: 0,
    depreciationRecordsCount: 0,
    invalidLedger: 'VALID',
  },
  ...extra,
});

const counter = (container: HTMLElement) =>
  container.querySelector<HTMLElement>('[data-discussion-counter]');

describe('the more info cell: the discussion counter', () => {
  it('shows the open count beside the other counters', () => {
    const { container } = renderWithRouter(
      <MoreInfo {...props({ discussions: { total: 4, open: 3 } })} />,
    );
    expect(counter(container)?.dataset.discussionCounter).toBe('open');
    expect(counter(container)?.textContent).toBe('3');
    // Last, after the ledger records.
    const labels = [...container.querySelectorAll('button')].map(b => b.getAttribute('aria-label'));
    expect(labels.at(-1)).toContain('Discussions: 3 open issues');
    expect(labels).toContain('Ledger records: 2');
  });

  it('shows the outlined mark when there are only notes or resolved issues', () => {
    const { container } = renderWithRouter(
      <MoreInfo {...props({ discussions: { total: 2, open: 0 } })} />,
    );
    expect(counter(container)?.dataset.discussionCounter).toBe('quiet');
    expect(counter(container)?.textContent).toBe('');
  });

  it('shows nothing for a charge with no discussions, or before they arrive', () => {
    const none = renderWithRouter(<MoreInfo {...props({ discussions: { total: 0, open: 0 } })} />);
    expect(counter(none.container)).toBeNull();
    const pending = renderWithRouter(<MoreInfo {...props()} />);
    expect(counter(pending.container)).toBeNull();
  });
});
