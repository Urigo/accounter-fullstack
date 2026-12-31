import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestEnvironment, type TestPayload } from '../../../../relay/testing-environment.js';
import {
  DynamicReportXlsxButton,
  ProfitAndLossXlsxButton,
  SalaryCostXlsxButton,
  TaxReportXlsxButton,
  TravellerReportXlsxButton,
  YearlyLedgerXlsxButton,
} from '../report-xlsx-button.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The buttons are rendered with no `<RelayProvider>`, as on the screens that read with urql. */

const { current, answerMock, downloadFileMock, toastErrorMock } = vi.hoisted(() => ({
  current: { environment: null as unknown },
  /** The server: gets the query's name and variables, and answers it */
  answerMock: vi.fn<(name: string, variables: unknown) => Promise<TestPayload>>(),
  downloadFileMock: vi.fn<(file: File) => void>(),
  toastErrorMock: vi.fn(),
}));

vi.mock('../../../../relay/environment.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  getRelayEnvironment: () => current.environment,
}));
vi.mock('sonner', () => ({ toast: { error: toastErrorMock } }));
vi.mock('../../../../helpers/files.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../../helpers/files.js')>()),
  downloadFile: downloadFileMock,
}));

const FILE = {
  fileName: 'ledger_2024.xlsx',
  mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  encodedContent: btoa('workbook bytes'),
};
const ANSWER: TestPayload = { data: { file: { id: 'file-1', ...FILE } } };

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  answerMock.mockReset().mockResolvedValue(ANSWER);
  current.environment = createTestEnvironment((name, variables) => answerMock(name, variables));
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

/** Waits until the button has a file or a failure, and React has shown it */
const settled = (): Promise<void> =>
  act(async () => {
    await vi.waitFor(() =>
      expect(downloadFileMock.mock.calls.length + toastErrorMock.mock.calls.length).toBe(1),
    );
  });

async function press(button: HTMLButtonElement): Promise<void> {
  act(() => button.click());
  await settled();
}

function render(element: ReactElement): HTMLButtonElement {
  act(() => root.render(element));
  return container.querySelector('button')!;
}

const DYNAMIC_REPORT = {
  name: 'Balance sheet',
  fromDate: '2024-01-01',
  toDate: '2024-12-31',
  ownerId: 'business-1',
  isDirty: false,
} as const;

describe('report Excel buttons', () => {
  it('downloads the file the server built, decoded and under its name', async () => {
    const button = render(<YearlyLedgerXlsxButton year={2024} />);
    await press(button);

    expect(downloadFileMock).toHaveBeenCalledTimes(1);
    const [file] = downloadFileMock.mock.calls[0];
    expect(file.name).toBe(FILE.fileName);
    expect(file.type).toBe(FILE.mimeType);
    expect(await file.text()).toBe('workbook bytes');
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  it.each([
    [<YearlyLedgerXlsxButton year={2024} />, 'YearlyLedger', { year: 2024 }],
    [
      <ProfitAndLossXlsxButton year={2024} referenceYears={[2023]} />,
      'ProfitAndLoss',
      { reportYear: 2024, referenceYears: [2023] },
    ],
    [
      <TaxReportXlsxButton year={2024} referenceYears={[]} />,
      'TaxReport',
      { reportYear: 2024, referenceYears: [] },
    ],
    [<SalaryCostXlsxButton year={2024} />, 'SalaryCost', { year: 2024 }],
    [
      <TravellerReportXlsxButton businessTripId="trip-1" attendeeId="attendee-1" />,
      'TravellerReport',
      { businessTripId: 'trip-1', attendeeId: 'attendee-1' },
    ],
    [
      <DynamicReportXlsxButton {...DYNAMIC_REPORT} />,
      'DynamicReport',
      {
        name: 'Balance sheet',
        fromDate: '2024-01-01',
        toDate: '2024-12-31',
        ownerId: 'business-1',
      },
    ],
  ])('asks for the report on screen %#', async (element, query, variables) => {
    const button = render(element);
    await press(button);
    expect(answerMock).toHaveBeenCalledExactlyOnceWith(`ReportXlsxButton${query}Query`, variables);
  });

  it('sends one request for a double click, and is ready again after it', async () => {
    let answer: (value: TestPayload) => void = () => {};
    answerMock.mockReturnValue(new Promise(resolve => (answer = resolve)));
    const button = render(<YearlyLedgerXlsxButton year={2024} />);
    act(() => {
      button.click();
      button.click();
    });
    await vi.waitFor(() => expect(answerMock).toHaveBeenCalled());
    expect(button.disabled).toBe(true);

    answer(ANSWER);
    await settled();
    expect(button.disabled).toBe(false);
    expect(answerMock).toHaveBeenCalledTimes(1);
    expect(downloadFileMock).toHaveBeenCalledTimes(1);
  });

  it("shows the server's message when the file cannot be built", async () => {
    answerMock.mockResolvedValue({
      data: null,
      errors: [{ message: 'Ledger record is not balanced (ID: 1)' }],
    });
    const button = render(<YearlyLedgerXlsxButton year={2024} />);
    await press(button);
    expect(downloadFileMock).not.toHaveBeenCalled();
    expect(toastErrorMock).toHaveBeenCalledExactlyOnceWith(
      'Error',
      expect.objectContaining({ description: 'Ledger record is not balanced (ID: 1)' }),
    );
    expect(button.disabled).toBe(false);
  });

  it('says that it failed when there is no message from the server', async () => {
    answerMock.mockRejectedValue(new Error('Failed to fetch'));
    const button = render(<YearlyLedgerXlsxButton year={2024} />);
    await press(button);
    expect(toastErrorMock).toHaveBeenCalledExactlyOnceWith(
      'Error',
      expect.objectContaining({
        description: 'The Excel file could not be created. Please try again.',
      }),
    );
  });

  it('is disabled for a dynamic report that is not saved', () => {
    expect(render(<DynamicReportXlsxButton {...DYNAMIC_REPORT} />).disabled).toBe(false);
    expect(render(<DynamicReportXlsxButton {...DYNAMIC_REPORT} isDirty />).disabled).toBe(true);
    expect(render(<DynamicReportXlsxButton {...DYNAMIC_REPORT} name={null} />).disabled).toBe(true);
  });
});
