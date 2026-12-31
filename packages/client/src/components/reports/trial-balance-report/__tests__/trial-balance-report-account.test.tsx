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
  foreignCurrenciesSum: [],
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

  const render = (
    withOpeningBalances: boolean,
    afterIncomeTransfer: boolean,
    shown: ExtendedBusiness = record,
  ) =>
    act(() =>
      root.render(
        <table>
          <tbody>
            <TrialBalanceReportBusiness
              record={shown}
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

  describe('foreign currencies', () => {
    const dollars = (raw: number) => ({ raw, formatted: `$ ${raw}` });
    const withDollars = {
      ...record,
      foreignCurrenciesSum: [
        {
          currency: 'USD',
          openingBalance: dollars(40),
          debit: dollars(0),
          credit: dollars(10),
          closingBalance: dollars(50),
        },
      ],
    } as unknown as ExtendedBusiness;
    const cellsOf = (row: Element) => [...row.children].map(cell => cell.textContent);

    it('has a line for each currency, under the columns of the account', () => {
      render(true, false, withDollars);

      const [accountRow, dollarsRow] = container.querySelectorAll('tr');
      expect(cellsOf(dollarsRow)).toEqual(['', 'USD', '$ 40', '', '$ 10', '$ 50', '']);
      // its first cell spans two columns
      expect(dollarsRow.children).toHaveLength(accountRow.children.length - 1);
    });

    it('keeps every amount left to right, for a negative one in Hebrew', () => {
      render(true, false, withDollars);

      const amounts = [...container.querySelectorAll('tr')[1].querySelectorAll('bdi[dir="ltr"]')];
      expect(amounts.map(amount => amount.textContent).filter(Boolean)).toEqual([
        '$ 40',
        '$ 10',
        '$ 50',
      ]);
    });

    it('leaves the closing balance empty on an account the income transfer closed', () => {
      const [sum] = withDollars.foreignCurrenciesSum;
      render(true, true, {
        ...withDollars,
        foreignCurrenciesSum: [{ ...sum, openingBalance: dollars(0), closingBalance: null }],
      } as unknown as ExtendedBusiness);

      const dollarsRow = container.querySelectorAll('tr')[1];
      expect(cellsOf(dollarsRow)).toEqual(['', 'USD', '', '', '$ 10', '', '']);
    });

    it('has none when the report has no opening balances', () => {
      render(false, false, withDollars);

      expect(container.textContent).not.toContain('USD');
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
