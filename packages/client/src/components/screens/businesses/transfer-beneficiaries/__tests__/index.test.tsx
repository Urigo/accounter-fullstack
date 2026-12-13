import { act, type ReactElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TransferBeneficiaries } from '../index.js';

const { useQueryMock, refetchMock, setBusinessMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  refetchMock: vi.fn(),
  setBusinessMock: vi.fn<
    (variables: { id: string; businessId: string | null }) => Promise<unknown>
  >(),
}));

vi.mock('urql', () => ({ useQuery: useQueryMock }));

vi.mock('../../../../../hooks/use-get-businesses.js', () => ({
  useGetBusinesses: () => ({
    selectableBusinesses: [{ value: 'biz-2', label: 'New Payee Ltd' }],
    fetching: false,
  }),
}));

vi.mock('../../../../../hooks/use-set-transfer-beneficiary-business.js', () => ({
  useSetTransferBeneficiaryBusiness: () => ({
    setTransferBeneficiaryBusiness: setBusinessMock,
    fetching: false,
  }),
}));

// The shared inputs pull in the whole common barrel (modals, router links); stand-ins keep the
// test on what this screen decides: which rows show, and what a save sends.
vi.mock('../../../../common/index.js', () => ({
  FinancialEntityLink: ({ entity }: { entity: { name: string } }): ReactElement => (
    <a href="#business">{entity.name}</a>
  ),
  SelectWithSearch: ({ onChange }: { onChange: (value: string | null) => void }): ReactElement => (
    <button type="button" data-testid="pick-business" onClick={() => onChange('biz-2')}>
      pick
    </button>
  ),
  Tooltip: ({ children }: { children: ReactNode }): ReactElement => <>{children}</>,
}));

vi.mock('../../../../layout/page-layout.js', () => ({
  PageLayout: ({
    title,
    headerActions,
    children,
  }: {
    title: string;
    headerActions: ReactNode;
    children: ReactNode;
  }): ReactElement => (
    <div>
      <h1>{title}</h1>
      {headerActions}
      {children}
    </div>
  ),
}));

// Synthetic names and accounts only.
const beneficiaries = [
  {
    id: 'tb1',
    name: 'EXAMPLE SUPPLIER GMBH',
    account: 'DE00123456780000000000',
    bankName: 'EXAMPLE BANK AG',
    country: 'GERMANY',
    lastTransferDate: '2026-11-02',
    business: { id: 'biz-1', name: 'Example Supplier GmbH', __typename: 'LtdFinancialEntity' },
  },
  {
    id: 'tb2',
    name: 'NEW PAYEE LTD',
    account: null,
    bankName: null,
    country: null,
    lastTransferDate: null,
    business: null,
  },
];

describe('TransferBeneficiaries screen', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    useQueryMock.mockReset();
    useQueryMock.mockReturnValue([
      { data: { bankTransferBeneficiaries: beneficiaries }, fetching: false, error: undefined },
      refetchMock,
    ]);
    refetchMock.mockReset();
    setBusinessMock.mockReset();
    setBusinessMock.mockResolvedValue({ id: 'tb2', business: { id: 'biz-2' } });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('lists every beneficiary, with the business of those that have one', () => {
    act(() => root.render(<TransferBeneficiaries />));

    expect(container.textContent).toContain('Transfer Beneficiaries (2)');
    expect(container.textContent).toContain('EXAMPLE SUPPLIER GMBH');
    expect(container.textContent).toContain('Example Supplier GmbH');
    expect(container.textContent).toContain('NEW PAYEE LTD');
    expect(container.textContent).toContain('Without a business only (1)');
  });

  it('shows only the beneficiaries without a business when asked', () => {
    act(() => root.render(<TransferBeneficiaries />));
    const toggle = container.querySelector<HTMLButtonElement>('#only-without-business');
    act(() => toggle!.click());

    expect(container.textContent).not.toContain('EXAMPLE SUPPLIER GMBH');
    expect(container.textContent).toContain('NEW PAYEE LTD');
  });

  it('saves the business picked for a beneficiary, then refetches', async () => {
    act(() => root.render(<TransferBeneficiaries />));
    act(() => container.querySelector<HTMLButtonElement>('[data-testid="pick-business"]')!.click());
    const save = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Save the business of NEW PAYEE LTD"]',
    );
    await act(async () => save!.click());

    expect(setBusinessMock).toHaveBeenCalledWith({ id: 'tb2', businessId: 'biz-2' });
    expect(refetchMock).toHaveBeenCalled();
  });

  it('clears the business of a beneficiary', async () => {
    act(() => root.render(<TransferBeneficiaries />));
    const clear = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Clear the business of EXAMPLE SUPPLIER GMBH"]',
    );
    await act(async () => clear!.click());

    expect(setBusinessMock).toHaveBeenCalledWith({ id: 'tb1', businessId: null });
  });
});
