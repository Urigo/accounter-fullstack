import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithRouter } from '@/test-utils/render-with-router.js';
import { Counterparty } from '../counterparty.js';

const { updateTransactions, updateCharge, regenerateLedgerRecords } = vi.hoisted(() => ({
  updateTransactions: vi.fn(async (_variables: unknown): Promise<string[]> => ['t-1']),
  updateCharge: vi.fn(async (_variables: unknown): Promise<unknown> => ({ id: 'c-1' })),
  regenerateLedgerRecords: vi.fn(async (_chargeIds: string[]): Promise<void> => {}),
}));
vi.mock('../../../../hooks/use-update-charge.js', () => ({
  useUpdateCharge: () => ({ updateCharge, fetching: false }),
}));
vi.mock('../../../../hooks/use-regenerate-ledger-records.js', () => ({
  useRegenerateLedgerRecords: () => ({ regenerateLedgerRecords, fetching: false }),
}));
vi.mock('../../../../hooks/use-update-transactions.js', () => ({
  useUpdateTransactions: () => ({ updateTransactions, fetching: false }),
}));

describe('charges table counterparty cell', () => {
  it('links a business counterparty to its business page', () => {
    const { container } = renderWithRouter(
      <Counterparty
        counterparty={{ id: 'b-1', __typename: 'LtdFinancialEntity', name: 'Acme' }}
        type="CommonCharge"
      />,
    );
    expect(container.querySelector('a')!.getAttribute('href')).toBe('/businesses/b-1');
  });

  it('links a tax-category counterparty to its tax category page', () => {
    const { container } = renderWithRouter(
      <Counterparty
        counterparty={{ id: 'tc-1', __typename: 'TaxCategory', name: 'Rent' }}
        type="CommonCharge"
      />,
    );
    const link = container.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/tax-categories/tc-1');
    expect(link.textContent).toBe('Rent');
  });

  it('shows the red indicator and no link when a required counterparty is missing', () => {
    const { container } = renderWithRouter(<Counterparty counterparty={undefined} type="CommonCharge" isMissing />);
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toContain('Missing');
    expect(container.querySelector('.bg-red-500')).not.toBeNull();
  });

  it('offers to set a missing counterparty when it knows the charge', () => {
    const { container } = renderWithRouter(
      <Counterparty counterparty={undefined} type="CommonCharge" isMissing chargeId="c-1" />,
    );
    const button = container.querySelector('button')!;
    expect(button.textContent).toBe('Set counterparty');
    expect(container.querySelector('.bg-red-500')).not.toBeNull();
  });

  it('shows a suggested counterparty, and sets it on the transactions when accepted', async () => {
    const onChange = vi.fn();
    const { container } = renderWithRouter(
      <Counterparty
        counterparty={undefined}
        type="CommonCharge"
        isMissing
        chargeId="c-1"
        onChange={onChange}
        suggestion={{
          counterparty: { id: 'b-1', __typename: 'LtdFinancialEntity', name: 'Acme Ltd' },
          transactionIds: ['t-1', 't-2'],
        }}
      />,
    );
    const [pill, accept] = container.querySelectorAll('button');
    expect(pill.textContent).toBe('Acme Ltd');
    expect(pill.className).toContain('border-dashed');
    await act(async () => {
      accept.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(updateTransactions).toHaveBeenCalledWith({
      transactionIds: ['t-1', 't-2'],
      fields: { counterpartyId: 'b-1' },
    });
    expect(onChange).toHaveBeenCalled();
  });

  it('offers a charge of fees alone the general fees booking, not a counterparty', async () => {
    const onChange = vi.fn();
    const { container } = renderWithRouter(
      <Counterparty
        counterparty={undefined}
        type="CommonCharge"
        isMissing
        chargeId="c-1"
        onChange={onChange}
        generalFees={{ id: 'tc-fees', name: 'General Fee' }}
      />,
    );
    const buttons = container.querySelectorAll('button');
    expect(buttons).toHaveLength(1);
    const [book] = buttons;
    expect(book.textContent).toBe('Book as General Fee');
    await act(async () => {
      book.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(updateCharge).toHaveBeenCalledWith({
      chargeId: 'c-1',
      fields: { type: 'COMMON', defaultTaxCategoryID: 'tc-fees' },
    });
    expect(regenerateLedgerRecords).toHaveBeenCalledWith(['c-1']);
    expect(updateTransactions).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenCalled();
  });

  it('suggests the counterparty of the fees first, when the fees have none yet', async () => {
    const { container } = renderWithRouter(
      <Counterparty
        counterparty={undefined}
        type="CommonCharge"
        isMissing
        chargeId="c-1"
        suggestion={{
          counterparty: { id: 'b-swift', __typename: 'LtdFinancialEntity', name: 'Swift' },
          transactionIds: ['t-fee'],
        }}
        generalFees={{ id: 'tc-fees', name: 'General Fee' }}
      />,
    );
    const [pill, accept] = container.querySelectorAll('button');
    expect(pill.textContent).toBe('Swift');
    expect(container.textContent).not.toContain('Book as General Fee');
    updateTransactions.mockClear();
    await act(async () => {
      accept.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(updateTransactions).toHaveBeenCalledWith({
      transactionIds: ['t-fee'],
      fields: { counterpartyId: 'b-swift' },
    });
  });

  it('lists the securities of a multi-security charge as business links', async () => {
    const { container } = renderWithRouter(
      <Counterparty
        counterparty={undefined}
        counterparties={[
          { id: 's-1', __typename: 'LtdFinancialEntity', name: 'Security A' },
          { id: 's-2', __typename: 'LtdFinancialEntity', name: 'Security B' },
        ]}
        type="ForeignSecuritiesCharge"
      />,
    );
    const trigger = container.querySelector('button')!;
    expect(trigger.textContent).toContain('2 securities');
    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    // The popover content is portalled to the body.
    const hrefs = [...document.body.querySelectorAll('a')].map(a => a.getAttribute('href'));
    expect(hrefs).toEqual(['/businesses/s-1', '/businesses/s-2']);
  });
});
