import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  TrialBalanceReportBusiness,
  type ExtendedBusiness,
} from '../trial-balance-report-account.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type CardProps = { businessID: string; showOpeningBalance?: boolean; note?: string };

const { cardMock } = vi.hoisted(() => ({ cardMock: vi.fn<(props: CardProps) => void>() }));

vi.mock('../../../business-ledger/business-extended-info.js', () => ({
  BusinessExtendedInfo: (props: CardProps): ReactNode => {
    cardMock(props);
    return <div data-testid="account-card" />;
  },
}));

// Invented account and amounts
const record = {
  business: { id: 'account-1', name: 'Sample Income' },
  credit: { formatted: '₪300', raw: 300 },
  debit: { formatted: '₪0', raw: 0 },
  total: { formatted: '₪300', raw: 300 },
  openingBalance: null,
  closingBalance: null,
} as unknown as ExtendedBusiness;

describe('TrialBalanceReportBusiness account card', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    cardMock.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (withOpeningBalances: boolean, afterIncomeTransfer: boolean) =>
    act(() =>
      root.render(
        <table>
          <tbody>
            <TrialBalanceReportBusiness
              record={record}
              sortCodeKey={810}
              filter={{ fromDate: '2031-01-01', toDate: '2031-12-31', afterIncomeTransfer }}
              isAllOpened
              withOpeningBalances={withOpeningBalances}
            />
          </tbody>
        </table>,
      ),
    );

  it('opens the card with an opening balance when the report has opening balances', () => {
    render(true, false);

    expect(cardMock.mock.calls.at(-1)![0]).toMatchObject({
      businessID: 'account-1',
      showOpeningBalance: true,
      note: undefined,
    });
  });

  it('opens the card without one when the report has no opening balances', () => {
    render(false, false);

    expect(cardMock.mock.calls.at(-1)![0]).toMatchObject({ showOpeningBalance: false });
  });

  it('says the card is before the income transfer when the report is after it', () => {
    render(true, true);

    expect(cardMock.mock.calls.at(-1)![0].note).toBe(
      'The account card shows the ledger records, before the income transfer.',
    );
  });
});
