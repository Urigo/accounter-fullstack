import { act, forwardRef, useImperativeHandle } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpenFinancialAccountModalOptions } from '../../../financial-accounts/modify-financial-account-dialog.js';
import type { FinancialAccount } from '../../../financial-accounts/types.js';
import { FinancialAccountsSection } from '../financial-account-section.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { useQueryMock, openMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  openMock: vi.fn<(account?: FinancialAccount, options?: OpenFinancialAccountModalOptions) => void>(),
}));

vi.mock('urql', () => ({ useQuery: useQueryMock }));

// The dialog itself is covered elsewhere: here only what the section asks it to open matters.
vi.mock('../../../financial-accounts/modify-financial-account-dialog.js', () => ({
  ModifyFinancialAccountModal: forwardRef(function ModalStub(_props, ref) {
    useImperativeHandle(ref, () => ({ open: openMock }));
    return null;
  }),
}));

vi.mock('../../../financial-accounts/financial-account-card.js', () => ({
  FinancialAccountCard: () => null,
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
    { id: 'atc-1', currency: 'ILS', taxCategory: { id: 'tc-ils', name: 'Broker ILS' } },
  ],
};

let search = '';
function LocationProbe() {
  search = useLocation().search;
  return null;
}

describe('FinancialAccountsSection', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useQueryMock.mockReturnValue([
      { data: { financialAccountsByOwner: [broker] }, fetching: false },
      vi.fn(),
    ]);
    openMock.mockClear();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (url: string) =>
    act(() =>
      root.render(
        <MemoryRouter initialEntries={[url]}>
          <FinancialAccountsSection adminId="admin" />
          <LocationProbe />
        </MemoryRouter>,
      ),
    );

  it('opens the linked account with a row for the missing currency, then drops the link', () => {
    render('/businesses/admin?tab=accounts&editAccount=account-broker&addCurrency=USD');

    expect(openMock).toHaveBeenCalledTimes(1);
    const [account, options] = openMock.mock.calls[0];
    expect(account?.id).toBe('account-broker');
    expect(account?.currencies).toEqual([
      { currency: 'ILS', taxCategory: { id: 'tc-ils', name: 'Broker ILS' } },
    ]);
    expect(options).toEqual({ addCurrency: 'USD' });
    expect(search).toBe('?tab=accounts');
  });

  it('ignores a currency it does not know', () => {
    render('/businesses/admin?tab=accounts&editAccount=account-broker&addCurrency=XYZ');

    expect(openMock).toHaveBeenCalledWith(expect.objectContaining({ id: 'account-broker' }), {
      addCurrency: undefined,
    });
  });

  it('opens nothing without a link', () => {
    render('/businesses/admin?tab=accounts');

    expect(openMock).not.toHaveBeenCalled();
  });

  it('opens nothing for an account it does not list, and drops the link', () => {
    render('/businesses/admin?tab=accounts&editAccount=account-unknown');

    expect(openMock).not.toHaveBeenCalled();
    expect(search).toBe('?tab=accounts');
  });
});
