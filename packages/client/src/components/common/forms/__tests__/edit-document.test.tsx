import { useEffect, useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EditDocument } from '../edit-document.js';

const state = vi.hoisted(() => ({
  documentType: 'INVOICE',
  /** The stored VAT; null is a document nobody has filled in yet, as email ingestion leaves it. */
  vat: { raw: 29.41, currency: 'ILS' } as { raw: number; currency: string } | null,
  /** How long the debtor/creditor list takes to load; 0 is a list the lookup cache holds. */
  entitiesDelayMs: 0,
  image: 'https://example.com/image',
  file: 'https://example.com/file',
  updateDocument: vi.fn<(variables: unknown) => Promise<unknown>>(),
}));

function useLoadedAfter(ms: number): boolean {
  const [loaded, setLoaded] = useState(ms === 0);
  useEffect(() => {
    const timer = setTimeout(() => setLoaded(true), ms);
    return () => clearTimeout(timer);
  }, [ms]);
  return loaded;
}

vi.mock('../../../../relay/form-query.js', () => ({
  useFormQuery: () => {
    const loaded = useLoadedAfter(10);
    const documentById = {
      __typename: 'Invoice',
      id: 'doc-1',
      documentType: state.documentType,
      image: state.image,
      file: state.file,
      description: 'Taxi ride',
      remarks: null,
      serialNumber: '1001',
      date: '2026-11-06',
      vat: state.vat,
      amount: { raw: 192, currency: 'ILS' },
      debtor: null,
      creditor: null,
      vatReportDateOverride: null,
      noVatAmount: null,
      allocationNumber: null,
      exchangeRateOverride: null,
    };
    return { data: loaded ? { documentById } : undefined, fetching: !loaded };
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
  useUpdateDocument: () => ({ fetching: false, updateDocument: state.updateDocument }),
}));

const onDone = vi.fn();
const onChange = vi.fn();

function openDialog(): void {
  render(
    <MemoryRouter>
      <EditDocument documentId="doc-1" onDone={onDone} onChange={onChange} />
    </MemoryRouter>,
  );
}

describe('EditDocument', () => {
  beforeEach(() => {
    state.documentType = 'INVOICE';
    state.vat = { raw: 29.41, currency: 'ILS' };
    state.entitiesDelayMs = 0;
    state.image = 'https://example.com/image';
    state.file = 'https://example.com/file';
    vi.clearAllMocks();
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

  it.each([
    ['opens both', 'https://api.example.com/files/0197f0a0-1111-7000-8000-000000000001'],
    ['has a copy of an issued invoice', 'https://invoicing.example.com/documents/17'],
  ])('offers no links to replace a file when Accounter %s', async (_case, file) => {
    const ours = 'https://api.example.com/files/0197f0a0-1111-7000-8000-000000000001';
    state.image = `${ours}/pages/1`;
    state.file = file;
    state.updateDocument.mockResolvedValue({ document: { id: 'doc-1' } });
    openDialog();

    fireEvent.change(await screen.findByLabelText('Remarks'), { target: { value: 'Paid' } });
    expect(screen.queryByText('File links')).toBeNull();
    expect(screen.queryByText('File URL')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    expect(state.updateDocument).toHaveBeenCalledExactlyOnceWith({
      documentId: 'doc-1',
      fields: { remarks: 'Paid' },
    });
  });

  it('sends only what changed, and closes once it is saved', async () => {
    state.updateDocument.mockResolvedValue({ document: { id: 'doc-1' } });
    openDialog();

    fireEvent.change(await screen.findByLabelText('Remarks'), { target: { value: 'Paid' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    expect(state.updateDocument).toHaveBeenCalledExactlyOnceWith({
      documentId: 'doc-1',
      fields: { remarks: 'Paid' },
    });
    expect(onChange).toHaveBeenCalledOnce();
  });

  it('does not send a VAT that has no amount', async () => {
    // The form copies the amount's currency onto the VAT, so a document with no VAT holds a VAT
    // with a currency and no amount. Returning a field to its stored value makes react-hook-form
    // recompute every dirty field, and that half-filled VAT then counts as changed.
    state.documentType = 'UNPROCESSED';
    state.vat = null;
    state.updateDocument.mockResolvedValue({ document: { id: 'doc-1' } });
    openDialog();

    const description = await screen.findByLabelText('Description');
    fireEvent.change(description, { target: { value: 'Bus ride' } });
    fireEvent.change(description, { target: { value: 'Taxi ride' } });
    fireEvent.change(screen.getByLabelText('Remarks'), { target: { value: 'Paid' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    expect(state.updateDocument).toHaveBeenCalledExactlyOnceWith({
      documentId: 'doc-1',
      fields: { remarks: 'Paid' },
    });
  });

  it('stays open with what was entered when the save fails', async () => {
    state.updateDocument.mockResolvedValue(undefined);
    openDialog();

    const remarks = await screen.findByLabelText<HTMLInputElement>('Remarks');
    fireEvent.change(remarks, { target: { value: 'Paid' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(state.updateDocument).toHaveBeenCalledOnce());
    expect(onDone).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    expect(remarks.value).toBe('Paid');
  });
});
