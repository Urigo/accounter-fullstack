import { act, forwardRef, useImperativeHandle } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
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

vi.mock('urql', () => ({ useQuery: useQueryMock }));

// The dialog's own behaviour is covered with it; here only how the section opens it matters.
vi.mock('../../../financial-accounts/modify-financial-account-dialog.js', () => ({
  ModifyFinancialAccountModal: forwardRef(function ModalStub(_props: object, ref): null {
    useImperativeHandle(ref, () => ({ open: openMock }));
    return null;
  }),
}));

let currentSearch = '';
function LocationProbe(): null {
  currentSearch = useLocation().search;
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
      { data: { financialAccountsByOwner: [] }, fetching: false },
      vi.fn(),
    ]);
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
});

