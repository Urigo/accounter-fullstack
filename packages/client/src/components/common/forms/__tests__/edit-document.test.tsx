import { useEffect, useState } from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EditDocument } from '../edit-document.js';

const state = vi.hoisted(() => ({
  documentType: 'INVOICE',
  /** How long the debtor/creditor list takes to load; 0 is a list the lookup cache holds. */
  entitiesDelayMs: 0,
}));

function useLoadedAfter(ms: number): boolean {
  const [loaded, setLoaded] = useState(ms === 0);
  useEffect(() => {
    const timer = setTimeout(() => setLoaded(true), ms);
    return () => clearTimeout(timer);
  }, [ms]);
  return loaded;
}

vi.mock('urql', async importOriginal => ({
  ...(await importOriginal<object>()),
  useQuery: () => {
    const loaded = useLoadedAfter(10);
    const documentById = {
      __typename: 'Invoice',
      id: 'doc-1',
      documentType: state.documentType,
      image: 'https://example.com/image',
      file: 'https://example.com/file',
      description: 'Taxi ride',
      remarks: null,
      serialNumber: '1001',
      date: '2026-11-06',
      vat: { raw: 29.41, currency: 'ILS' },
      amount: { raw: 192, currency: 'ILS' },
      debtor: null,
      creditor: null,
      vatReportDateOverride: null,
      noVatAmount: null,
      allocationNumber: null,
      exchangeRateOverride: null,
    };
    return [{ data: loaded ? { documentById } : undefined, fetching: !loaded }, vi.fn()];
  },
}));

vi.mock('../../../../hooks/use-get-financial-entities.js', () => ({
  useGetFinancialEntities: () => ({
    fetching: !useLoadedAfter(state.entitiesDelayMs),
    refresh: vi.fn(),
    financialEntities: [],
    selectableFinancialEntities: [],
  }),
}));

vi.mock('../../../../hooks/use-update-document.js', () => ({
  useUpdateDocument: () => ({ fetching: false, updateDocument: vi.fn() }),
}));

function openDialog(): void {
  render(
    <MemoryRouter>
      <EditDocument documentId="doc-1" onDone={vi.fn()} onChange={vi.fn()} />
    </MemoryRouter>,
  );
}

describe('EditDocument', () => {
  beforeEach(() => {
    state.documentType = 'INVOICE';
    state.entitiesDelayMs = 0;
  });

  it.each([
    ['loads after the document', 50],
    ['is already cached', 0],
  ])('shows the stored financial fields when the debtor list %s', async (_case, delayMs) => {
    state.entitiesDelayMs = delayMs;
    openDialog();

    const serialNumber = await screen.findByLabelText<HTMLInputElement>('Serial Number');
    expect(serialNumber.value).toBe('1001');
    expect(screen.getByText('Debtor')).toBeTruthy();
    expect(screen.getByText('Creditor')).toBeTruthy();
    expect(screen.getByText('VAT report date')).toBeTruthy();
  });

  it('leaves the financial fields out for a document of another type', async () => {
    state.documentType = 'OTHER';
    openDialog();

    await screen.findByText('Image URL');
    expect(screen.queryByText('Serial Number')).toBeNull();
  });
});
