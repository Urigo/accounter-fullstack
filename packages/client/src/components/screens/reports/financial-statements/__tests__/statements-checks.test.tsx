import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StatementsChecks_statements$key } from '../../../../../relay/__generated__/StatementsChecks_statements.graphql.js';
import { fragmentKey } from '../../../../../relay/testing.js';
import { byTestId, cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import { StatementsChecks } from '../statements-checks.js';
import { CHECKS, type CheckFixture } from './document-fixture.js';

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));

// one made-up line has Hebrew, which starts with a Latin name set apart by direction marks
vi.mock('../../../../../i18n/server-text.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../../../i18n/server-text.js')>()),
  serverText: (message: string) =>
    message === 'MOCK, sold 2025-03-12' ? '\u2068MOCK\u2069, נמכר \u20682025-03-12\u2069' : message,
}));

const renderChecks = (checks: CheckFixture[]) =>
  render(<StatementsChecks data={fragmentKey<StatementsChecks_statements$key>({ checks })} />);

describe('StatementsChecks', () => {
  afterEach(cleanup);

  it('lists a row per check, what failed first', async () => {
    const el = await renderChecks(CHECKS);
    const rows = [...el.querySelectorAll<HTMLElement>('[data-testid^="check-"]')];
    expect(rows.map(row => [row.dataset['testid'], row.dataset['status']])).toEqual([
      ['check-all-placed', 'FAIL'],
      ['check-notes-reviewed', 'FAIL'],
      ['check-shown-sums', 'INFO'],
      ['check-links', 'PASS'],
    ]);
    expect(rows.map(row => row.querySelector('[data-slot="badge"]')?.textContent)).toEqual([
      'Failed',
      'Failed',
      'Info',
      'Passed',
    ]);
  });

  it('shows the sentence of a check and its details as a list', async () => {
    const el = await renderChecks(CHECKS);
    const failed = byTestId(el, 'check-all-placed');
    expect(failed.querySelector('p')?.textContent).toBe(
      'Made-up sentence: 2 accounts sit under no row.',
    );
    expect([...failed.querySelectorAll('ul li')].map(li => li.textContent)).toEqual([
      'Made-up bank account: 1,000.00',
      'Made-up supplier: 250.00',
    ]);
    // a check with nothing to name has no list
    expect(byTestId(el, 'check-links').querySelector('ul')).toBeNull();
  });

  it('shows the details of a check that passes, too', async () => {
    const el = await renderChecks([
      {
        key: 'balance-sheet-equal',
        status: 'PASS',
        message: 'Made-up sentence: the balance sheet balances.',
        details: ['Made-up detail: the ledger differs by 0.40, under a shekel.'],
      },
    ]);
    const passed = byTestId(el, 'check-balance-sheet-equal');
    expect(passed.dataset['status']).toBe('PASS');
    expect([...passed.querySelectorAll('ul li')].map(li => li.textContent)).toEqual([
      'Made-up detail: the ledger differs by 0.40, under a shekel.',
    ]);
  });

  it('lays a translated detail out in the direction of the page, whatever it starts with', async () => {
    const el = await renderChecks([
      {
        key: 'sales-read',
        status: 'FAIL',
        message: 'Made-up sentence.',
        details: ['MOCK, sold 2025-03-12', 'A detail with no Hebrew'],
      },
    ]);
    const items = [...byTestId(el, 'check-sales-read').querySelectorAll('ul li')];
    expect(items.map(li => li.getAttribute('dir'))).toEqual([null, 'auto']);
  });

  it('sums the outcome up in one line', async () => {
    const all = await renderChecks(CHECKS);
    expect(byTestId(all, 'checks-summary').textContent).toBe('2 checks fail');
    cleanup();

    const one = await renderChecks(CHECKS.filter(check => check.key !== 'notes-reviewed'));
    expect(byTestId(one, 'checks-summary').textContent).toBe('1 check fails');
    cleanup();

    // information is not a failure
    const none = await renderChecks(CHECKS.filter(check => check.status !== 'FAIL'));
    expect(byTestId(none, 'checks-summary').textContent).toBe('All checks pass');
  });
});
