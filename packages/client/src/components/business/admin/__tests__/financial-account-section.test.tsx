import { act, forwardRef, useImperativeHandle } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Currency, FinancialAccountType } from '@/gql/graphql.js';
import type { AccountPrefill } from '../../../financial-accounts/account-prefill-params.js';
import type { FinancialAccount } from '../../../financial-accounts/types.js';
import { FinancialAccountsSection } from '../financial-account-section.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { useQueryMock, openMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  openMock: vi.fn<(account?: FinancialAccount, prefill?: AccountPrefill) => void>(),
}));

// The component reads its query through Relay, in the shape urql's `useQuery` gives.
vi.mock('../../../../relay/section-query.js', () => ({
  useSectionQuery: (query: unknown, variables: unknown, options: object = {}) =>
    useQueryMock({ query, variables, ...options }),
}));

// The dialog's own behaviour is covered with it; here only how the section opens it matters.
vi.mock('../../../financial-accounts/modify-financial-account-dialog.js', () => ({
  ModifyFinancialAccountModal: forwardRef(function ModalStub(_props: object, ref): null {
    useImperativeHandle(ref, () => ({ open: openMock }));
    return null;
  }),
}));

vi.mock('../../../financial-accounts/financial-account-card.js', () => ({
  FinancialAccountCard: (): null => null,
}));

// All IDs and names below are made up.
const broker = {
  id: 'account-broker',
  __typename: 'ForeignSecuritiesFinancialAccount',
  name: 'Broker',
  number: 'U1234567',
  type: 'FOREIGN_SECURITIES',
  privateOrBusiness: 'BUSINESS',
  accountTaxCategories: [
    {
      id: 'atc-1',
      currency: 'ILS',
      taxCategory: { id: 'tc-ils', name: 'Broker ILS' },
      nonTradableTaxCategory: null,
    },
  ],
};

let currentSearch = '';
function LocationProbe(): null {
  currentSearch = useLocation().search;
  return null;
}

describe('FinancialAccountsSection', () => {
  let container: HTMLDivElement;
  let root: Root;

  const mockAccounts = (accounts: (typeof broker)[] | undefined): void => {
    useQueryMock.mockReturnValue([
      {
        data: accounts ? { financialAccountsByOwner: accounts } : undefined,
        fetching: !accounts,
      },
      vi.fn(),
    ]);
  };

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    mockAccounts([]);
    openMock.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (search: string): void =>
    act(() =>
      root.render(
        <MemoryRouter initialEntries={[`/businesses/owner${search}`]}>
          <FinancialAccountsSection adminId="owner" />
          <LocationProbe />
        </MemoryRouter>,
      ),
    );

  it('opens the new account dialog from a prefill link, once, and drops the link params', (): void => {
    render(
      '?tab=accounts&newAccount=1&type=CREDIT_CARD&number=1234&name=Leumi%20card%201234&currencies=ILS',
    );

    expect(openMock).toHaveBeenCalledTimes(1);
    expect(openMock).toHaveBeenCalledWith(undefined, {
      type: FinancialAccountType.CreditCard,
      number: '1234',
      name: 'Leumi card 1234',
      currencies: [Currency.Ils],
    });
    expect(currentSearch).toBe('?tab=accounts');
  });

  it('does not open the dialog without a prefill link', (): void => {
    render('?tab=accounts');

    expect(openMock).not.toHaveBeenCalled();
    expect(currentSearch).toBe('?tab=accounts');
  });

  it('opens the linked account with its missing currency, once, and drops the link params', (): void => {
    mockAccounts([broker]);
    render('?tab=accounts&editAccount=account-broker&currencies=USD');

    expect(openMock).toHaveBeenCalledTimes(1);
    const [account, prefill] = openMock.mock.calls[0];
    expect(account?.id).toBe('account-broker');
    expect(account?.currencies).toEqual([
      {
        currency: Currency.Ils,
        taxCategory: { id: 'tc-ils', name: 'Broker ILS' },
        nonTradableTaxCategory: null,
      },
    ]);
    expect(prefill).toEqual({ currencies: [Currency.Usd] });
    expect(currentSearch).toBe('?tab=accounts');
  });

  it('keeps an edit link until the accounts are in', (): void => {
    mockAccounts(undefined);
    render('?tab=accounts&editAccount=account-broker&currencies=USD');

    expect(openMock).not.toHaveBeenCalled();
    expect(currentSearch).toBe('?tab=accounts&editAccount=account-broker&currencies=USD');

    mockAccounts([broker]);
    render('?tab=accounts&editAccount=account-broker&currencies=USD');

    expect(openMock).toHaveBeenCalledTimes(1);
    expect(currentSearch).toBe('?tab=accounts');
  });

  it('says that there are no accounts only when the server said so', (): void => {
    render('?tab=accounts');
    expect(container.textContent).toContain('No financial accounts added yet.');

    useQueryMock.mockReturnValue([
      { data: undefined, fetching: false, error: new Error('The server is down') },
      vi.fn(),
    ]);
    render('?tab=accounts');
    expect(container.textContent).toContain('Failed to load the financial accounts');
    expect(container.textContent).toContain('The server is down');
    expect(container.textContent).not.toContain('No financial accounts added yet.');
  });

  it('opens nothing for an account it does not list, and drops the link params', (): void => {
    mockAccounts([broker]);
    render('?tab=accounts&editAccount=account-unknown&currencies=USD');

    expect(openMock).not.toHaveBeenCalled();
    expect(currentSearch).toBe('?tab=accounts');
  });
});
