import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestEnvironment, type TestPayload } from '../../../relay/testing-environment.js';
import { DownloadChargesCsv } from '../download-charges-csv.js';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/** The export button: it makes a file of the whole answer, or none at all. */

const { current, toastError, createFile } = vi.hoisted(() => ({
  current: { environment: null as unknown },
  toastError: vi.fn<(title: string, options?: { description?: string }) => void>(),
  createFile: vi.fn<(create: () => Promise<{ fileContent: string; fileName: string }>) => void>(),
}));

vi.mock('../../../relay/environment.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  getRelayEnvironment: () => current.environment,
  useCurrentRelayEnvironment: () => current.environment,
}));
vi.mock('sonner', () => ({ toast: { error: toastError } }));
vi.mock('../../common/index.js', () => ({
  DownloadCSVButton: ({
    createFileVariables,
  }: {
    createFileVariables: () => Promise<{ fileContent: string; fileName: string }>;
  }) => <button type="button" onClick={() => createFile(createFileVariables)} />,
}));

const charge = {
  __typename: 'CommonCharge',
  id: 'charge-1',
  minEventDate: '2025-03-01',
  minDebitDate: null,
  minDocumentsDate: null,
  totalAmount: null,
  vat: null,
  counterparty: null,
  userDescription: 'Office rent',
  tags: [],
  taxCategory: null,
  accountantApproval: 'APPROVED',
  validationData: null,
  missingInfoSuggestions: null,
  metadata: null,
  ledger: { balance: null, validate: { isValid: true, errors: [] } },
  transactions: [],
  additionalDocuments: [],
};

describe('DownloadChargesCsv', () => {
  let container: HTMLDivElement;
  let root: Root;
  const sent: unknown[] = [];

  /** Renders the button with a server that gives `answer`, presses it, and makes its file. */
  const exportCharges = async (
    answer: TestPayload,
  ): Promise<{ fileContent: string; fileName: string }> => {
    current.environment = createTestEnvironment((name, variables) => {
      sent.push([name, variables]);
      return answer;
    });
    act(() => root.render(<DownloadChargesCsv chargeIds={['charge-1']} />));
    act(() => container.querySelector('button')!.click());
    return createFile.mock.calls[0]![0]();
  };

  beforeEach(() => {
    sent.length = 0;
    vi.clearAllMocks();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('makes the file of the charges the server sends', async () => {
    const { fileContent } = await exportCharges({ data: { chargesByIDs: [charge] } });

    expect(sent).toEqual([['DownloadChargesCsvQuery', { chargeIDs: ['charge-1'] }]]);
    expect(fileContent).toContain('Office rent');
    expect(toastError).not.toHaveBeenCalled();
  });

  it('makes no file when a part of the answer failed', async () => {
    const partial = exportCharges({
      data: { chargesByIDs: [{ ...charge, vat: null }] },
      errors: [{ message: 'VAT is unavailable', path: ['chargesByIDs', '0', 'vat'] }],
    });

    await expect(partial).rejects.toThrow('VAT is unavailable');
    expect(toastError).toHaveBeenCalledWith('Error', {
      description: 'Failed to fetch charges for CSV export',
    });
  });
});
