import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DepreciationReportXlsxQuery } from '../../../../../gql/graphql.js';
import { DepreciationXlsxDownloadButton } from '../download-xlsx-button.js';
import { t } from '../i18n.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { queryMock, downloadFileMock, toastErrorMock } = vi.hoisted(() => ({
  queryMock: vi.fn(),
  downloadFileMock: vi.fn<(file: File) => void>(),
  toastErrorMock: vi.fn(),
}));

vi.mock('urql', () => ({ useClient: () => ({ query: queryMock }) }));
vi.mock('sonner', () => ({ toast: { error: toastErrorMock } }));
vi.mock('../../../../../helpers/files.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../../../helpers/files.js')>()),
  downloadFile: downloadFileMock,
}));

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const filters = { year: 2025, financialEntityId: 'business-1' };

function resolveQuery(result: { data?: DepreciationReportXlsxQuery; error?: unknown }): void {
  queryMock.mockReturnValue({ toPromise: () => Promise.resolve(result) });
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  queryMock.mockReset();
  downloadFileMock.mockReset();
  toastErrorMock.mockReset();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function renderAndClick(): Promise<void> {
  act(() =>
    root.render(<DepreciationXlsxDownloadButton filters={filters} t={key => t('en', key)} />),
  );
  const button = container.querySelector('button')!;
  expect(button.textContent).toBe('Export form 1342 (XLSX)');
  await act(async () => button.click());
}

describe('DepreciationXlsxDownloadButton', () => {
  it('fetches the workbook for the current filters and downloads it decoded', async () => {
    const content = 'PK\u0003\u0004 workbook bytes';
    resolveQuery({
      data: {
        depreciationReportXlsx: {
          id: 'file-1',
          fileName: '1342_depreciation_2025.xlsx',
          mimeType: XLSX_MIME,
          encodedContent: btoa(content),
        },
      },
    });

    await renderAndClick();

    expect(queryMock).toHaveBeenCalledWith(
      expect.anything(),
      { filters },
      expect.objectContaining({ requestPolicy: 'network-only' }),
    );
    expect(downloadFileMock).toHaveBeenCalledTimes(1);
    const file = downloadFileMock.mock.calls[0][0];
    expect(file.name).toBe('1342_depreciation_2025.xlsx');
    expect(file.type).toBe(XLSX_MIME);
    expect(await file.text()).toBe(content);
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  it('shows a toast and downloads nothing when the query fails', async () => {
    resolveQuery({ error: { graphQLErrors: [{ message: 'Year is required' }] } });

    await renderAndClick();

    expect(downloadFileMock).not.toHaveBeenCalled();
    expect(toastErrorMock).toHaveBeenCalledWith('Failed to export form 1342 (XLSX)', {
      description: 'Year is required',
    });
  });

  it('ignores a second click while the export is in flight', async () => {
    resolveQuery({ error: { graphQLErrors: [{ message: 'x' }] } });
    act(() =>
      root.render(<DepreciationXlsxDownloadButton filters={filters} t={key => t('en', key)} />),
    );
    const button = container.querySelector('button')!;

    // React does not re-render between these two clicks, so the second one reaches a button that
    // is still enabled; only the in-flight guard stops it.
    await act(async () => {
      button.click();
      button.click();
    });

    expect(queryMock).toHaveBeenCalledTimes(1);
  });

  it('is disabled when there is no report to export', () => {
    act(() =>
      root.render(
        <DepreciationXlsxDownloadButton filters={filters} disabled t={key => t('en', key)} />,
      ),
    );
    expect(container.querySelector('button')!.disabled).toBe(true);
  });
});
