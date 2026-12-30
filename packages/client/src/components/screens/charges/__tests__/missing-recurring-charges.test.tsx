import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserContext, type UserInfo } from '../../../../providers/user-context.js';
import { renderWithRouter } from '../../../../test-utils/render-with-router.js';
import { MissingRecurringCharges } from '../missing-recurring-charges.js';

const { useQueryMock } = vi.hoisted(() => ({ useQueryMock: vi.fn() }));

vi.mock('../../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../../relay/testing.js')).mockedSectionQuery(useQueryMock),
}));

/* All vendors, ids and amounts below are made up. */
const data = {
  missingRecurringCharges: [
    {
      id: 'missing-1',
      kind: 'NO_CHARGE',
      cadence: 'MONTHLY',
      expectedDate: '2026-12-18',
      usualAmount: { formatted: '₪ 555.24' },
      counterparty: { id: 'vendor-1', name: 'Nimbus Hosting' },
      lastCharge: { id: 'charge-1', minEventDate: '2026-11-18', minDocumentsDate: '2026-11-18' },
    },
    {
      id: 'missing-2',
      kind: 'NO_DOCUMENT',
      cadence: 'QUARTERLY',
      expectedDate: '2026-12-05',
      usualAmount: { formatted: '$ 90.00' },
      counterparty: { id: 'vendor-2', name: 'Quill Software' },
      lastCharge: { id: 'charge-2', minEventDate: '2026-12-06', minDocumentsDate: null },
    },
  ],
};

function render(ledgerLock: string | null = null) {
  const userContext = { context: { ledgerLock } } as unknown as UserInfo;
  return renderWithRouter(
    <UserContext.Provider value={{ userContext, setUserContext: vi.fn() }}>
      <MissingRecurringCharges />
    </UserContext.Provider>,
  );
}

beforeEach(() => {
  useQueryMock.mockReset().mockReturnValue([{ data, fetching: false }, vi.fn()]);
});

describe('Missing Recurring Charges', () => {
  it('lists each missing period with what is missing, when and how much', () => {
    const { container } = render();
    const rows = [...container.querySelectorAll('[data-testid="missing-recurring-row"]')];

    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('Nimbus Hosting');
    expect(rows[0].textContent).toContain('Monthly');
    expect(rows[0].textContent).toContain('No charge');
    expect(rows[0].textContent).toContain('18/12/26');
    expect(rows[0].textContent).toContain('₪ 555.24');
    expect(rows[0].textContent).toContain('Last paid on 18/11/26');
    expect(rows[1].textContent).toContain('Quarterly');
    expect(rows[1].textContent).toContain('No document');
    expect(rows[1].textContent).toContain('Paid on 06/12/26, no document');
  });

  it('links each row to the vendor and to its last charge', () => {
    const { container } = render();
    const links = [
      ...container.querySelectorAll<HTMLAnchorElement>('[data-testid="missing-recurring-row"] a'),
    ].map(link => link.getAttribute('href'));

    expect(links).toEqual([
      '/businesses/vendor-1',
      '/charges/charge-1',
      '/businesses/vendor-2',
      '/charges/charge-2',
    ]);
  });

  it('asks for every period when the ledger is not locked', () => {
    render();
    expect(useQueryMock).toHaveBeenCalledWith(
      expect.objectContaining({
        query: 'MissingRecurringChargesQuery',
        variables: { fromDate: null },
      }),
    );
  });

  it('asks only for the periods after the ledger lock, and says so', () => {
    const { container } = render('2026-06-30');
    expect(useQueryMock).toHaveBeenCalledWith(
      expect.objectContaining({ variables: { fromDate: '2026-07-01' } }),
    );
    expect(container.textContent).toContain('Showing periods since 01/07/2026');
  });

  it('says so when nothing is missing', () => {
    useQueryMock.mockReturnValue([
      { data: { missingRecurringCharges: [] }, fetching: false },
      vi.fn(),
    ]);
    const { container } = render();
    expect(container.querySelectorAll('[data-testid="missing-recurring-row"]')).toHaveLength(0);
    expect(container.textContent).toContain(
      'No recurring vendor is missing a charge or a document.',
    );
  });

  it('shows the failure when the list could not be loaded', () => {
    useQueryMock.mockReturnValue([
      { data: undefined, fetching: false, error: new Error('The server is away') },
      vi.fn(),
    ]);
    const { container } = render();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('The server is away');
    expect(container.querySelector('table')).toBeNull();
  });
});
