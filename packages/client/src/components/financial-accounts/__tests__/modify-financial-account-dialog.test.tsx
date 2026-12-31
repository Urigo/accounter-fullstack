import type { UseCreateFinancialAccountMutation } from '../../../relay/__generated__/UseCreateFinancialAccountMutation.graphql.js';
import { act, createRef, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Currency, FinancialAccountType } from '@/gql/graphql.js';
import { PrivateOrBusinessType } from '@/gql/schema-types.js';
import {
  ModifyFinancialAccountModal,
  type ModifyFinancialAccountModalRef,
} from '../modify-financial-account-dialog.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TAX_CATEGORY_ID = '00000000-0000-4000-8000-0000000000c1';

const { createFinancialAccountMock } = vi.hoisted(() => ({
  createFinancialAccountMock: vi.fn<(variables: UseCreateFinancialAccountMutation['variables']) => Promise<void>>(),
}));

vi.mock('@/hooks/use-create-financial-account.js', () => ({
  useCreateFinancialAccount: () => ({
    creating: false,
    createFinancialAccount: createFinancialAccountMock,
  }),
}));

vi.mock('@/hooks/use-update-financial-account.js', () => ({
  useUpdateFinancialAccount: () => ({ updating: false, updateFinancialAccount: vi.fn() }),
}));

vi.mock('@/hooks/use-get-tax-categories.js', () => ({
  useGetTaxCategories: () => ({
    fetching: false,
    selectableTaxCategories: [{ value: TAX_CATEGORY_ID, label: 'Bank USD' }],
  }),
}));

type SelectStubProps = {
  data?: Array<{ value: string; label: string }>;
  value?: string | null;
  onChange: (value: string | null) => void;
};

/** A native select in place of the popover combo box, so a test can pick an option directly */
vi.mock('../../common/inputs/combo-box.js', () => ({
  ComboBox: ({ data = [], value, onChange }: SelectStubProps): ReactElement => (
    <select
      aria-label="Tax category"
      value={value ?? ''}
      onChange={event => onChange(event.target.value || null)}
    >
      <option value="" />
      {data.map(option => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}));

function input(name: string): HTMLInputElement {
  const element = document.querySelector<HTMLInputElement>(`input[name="${name}"]`);
  if (!element) throw new Error(`No input named ${name}`);
  return element;
}

/** An input by its visible label, as the form wires `htmlFor` to the control's id */
function labelled(text: string): HTMLInputElement {
  const label = [...document.querySelectorAll('label')].find(l => l.textContent === text);
  const element = label && document.getElementById(label.htmlFor);
  if (!(element instanceof HTMLInputElement)) throw new Error(`No input labelled ${text}`);
  return element;
}

function choose(select: HTMLSelectElement, value: string): void {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
    setter?.call(select, value);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

describe('ModifyFinancialAccountModal', () => {
  let container: HTMLDivElement;
  let root: Root;
  const ref = createRef<ModifyFinancialAccountModalRef>();

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    createFinancialAccountMock.mockReset();
    createFinancialAccountMock.mockResolvedValue(undefined);
    act(() => root.render(<ModifyFinancialAccountModal ownerId="owner" ref={ref} />));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const openWithPrefill = () =>
    act(() =>
      ref.current?.open(undefined, {
        type: FinancialAccountType.BankAccount,
        number: '12345',
        name: 'Leumi 12345',
        bankNumber: 10,
        branchNumber: 800,
        currencies: [Currency.Usd],
      }),
    );

  const openWithPrefillCurrencies = (currencies: Currency[]) =>
    act(() =>
      ref.current?.open(undefined, {
        type: FinancialAccountType.BankAccount,
        number: '12345',
        name: 'Leumi 12345',
        bankNumber: 10,
        branchNumber: 800,
        currencies,
      }),
    );

  it('opens a new account filled in from a prefill, with a currency row awaiting its tax category', () => {
    openWithPrefill();

    expect(input('name').value).toBe('Leumi 12345');
    expect(input('number').value).toBe('12345');
    expect(labelled('Bank Number *').value).toBe('10');
    expect(labelled('Branch Number *').value).toBe('800');
    expect(document.querySelector('[aria-label="Remove currency USD"]')).not.toBeNull();
    expect(document.querySelector<HTMLSelectElement>('select[aria-label="Tax category"]')?.value).toBe(
      '',
    );
    expect(document.body.textContent).toContain('The ledger needs a tax category for each currency');
  });

  it('creates the account with its currencies and their tax categories', async () => {
    openWithPrefill();
    const select = document.querySelector<HTMLSelectElement>('select[aria-label="Tax category"]');
    if (!select) throw new Error('No tax category select');
    choose(select, TAX_CATEGORY_ID);

    const form = input('name').closest('form');
    await act(async () => {
      form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(createFinancialAccountMock).toHaveBeenCalledWith({
      input: {
        name: 'Leumi 12345',
        number: '12345',
        ownerId: 'owner',
        type: FinancialAccountType.BankAccount,
        privateOrBusiness: PrivateOrBusinessType.Private,
        bankAccountDetails: { bankNumber: 10, branchNumber: 800 },
        currencies: [{ currency: Currency.Usd, taxCategoryId: TAX_CATEGORY_ID }],
      },
    });
  });

  it('adds a row for a currency not listed yet, and refuses the same currency twice', async () => {
    openWithPrefill();
    const addButton = [...document.querySelectorAll('button')].find(b =>
      b.textContent?.includes('Add Currency'),
    );
    if (!addButton) throw new Error('No Add Currency button');
    act(() => addButton.click());

    // USD is listed already, so the new row starts on another currency.
    const removeLabels = [...document.querySelectorAll('[aria-label^="Remove currency"]')].map(b =>
      b.getAttribute('aria-label'),
    );
    expect(removeLabels).toHaveLength(2);
    expect(removeLabels[0]).toBe('Remove currency USD');
    expect(removeLabels[1]).not.toBe('Remove currency USD');

    // Two USD rows, as a hand-edited form could have: the server would refuse the second.
    openWithPrefillCurrencies([Currency.Usd, Currency.Usd]);
    for (const select of document.querySelectorAll<HTMLSelectElement>(
      'select[aria-label="Tax category"]',
    )) {
      choose(select, TAX_CATEGORY_ID);
    }
    const form = input('name').closest('form');
    await act(async () => {
      form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(createFinancialAccountMock).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('USD is already listed');
  });

  it('edits an account with a row added for each currency it has no tax category for', () => {
    act(() =>
      ref.current?.open(
        {
          id: 'account-broker',
          name: 'Broker',
          number: 'U1234567',
          type: FinancialAccountType.ForeignSecurities,
          currencies: [{ currency: Currency.Ils, taxCategory: { id: 'tc-ils', name: 'Broker ILS' } }],
        },
        { currencies: [Currency.Ils, Currency.Usd] },
      ),
    );

    expect(input('name').value).toBe('Broker');
    expect(document.querySelectorAll('[aria-label^="Remove currency"]')).toHaveLength(2);
    expect(document.querySelector('[aria-label="Remove currency ILS"]')).not.toBeNull();
    expect(document.querySelector('[aria-label="Remove currency USD"]')).not.toBeNull();
  });

  it('opens empty for a plain new account after a prefilled one', () => {
    openWithPrefill();
    act(() => ref.current?.open());

    expect(input('name').value).toBe('');
    expect(input('number').value).toBe('');
    expect(document.querySelector('[aria-label^="Remove currency"]')).toBeNull();
  });
});
