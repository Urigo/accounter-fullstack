import { act } from 'react';
import { GraphQLError } from 'graphql';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CombinedError } from 'urql';
import { UniformFormatFilesDownloadModal } from '../uniform-format-files-modal.js';

/*
 * What the uniform format dialog tells the user after asking the server for the files: the
 * server's own message when it refuses the export, and the warnings that come with files it did
 * produce.
 */

const { downloadFileMock, useQueryMock } = vi.hoisted(() => ({
  downloadFileMock: vi.fn(),
  useQueryMock: vi.fn(),
}));

vi.mock('urql', async importOriginal => ({
  ...(await importOriginal<object>()),
  useQuery: useQueryMock,
}));
vi.mock('../../../../helpers/index.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  downloadFile: downloadFileMock,
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

type Result = { data?: unknown; error?: CombinedError; fetching: boolean; stale: boolean };

/** The query is paused until the form is sent; sending it answers with `result`. */
function answersWith(result: Omit<Result, 'fetching' | 'stale'>): void {
  let current: Result = { fetching: false, stale: false };
  const refetch = () => {
    current = { ...result, fetching: false, stale: false };
  };
  useQueryMock.mockImplementation(() => [current, refetch]);
}

let root: Root | null = null;
const onOpenChange = vi.fn();

async function generate(): Promise<void> {
  const container = document.createElement('div');
  document.body.append(container);
  await act(async () => {
    root = createRoot(container);
    root.render(<UniformFormatFilesDownloadModal open onOpenChange={onOpenChange} />);
  });
  await act(async () => {
    document
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
}

const text = (role: string): string => document.querySelector(`[role="${role}"]`)?.textContent ?? '';

describe('UniformFormatFilesDownloadModal', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    document.body.innerHTML = '';
  });

  it('shows the message the server refuses the export with, and downloads nothing', async () => {
    const message = [
      'The uniform format files were not produced. Problems to fix first: 1',
      'The ledger of charge charge-1 (/charges/charge-1) does not balance: debit 100.00, credit 117.00',
    ].join('\n');
    answersWith({
      error: new CombinedError({
        graphQLErrors: [
          new GraphQLError(message, { extensions: { code: 'UNIFORM_FORMAT_NOT_BALANCED' } }),
        ],
      }),
    });

    await generate();

    expect(text('alert')).toBe(message);
    expect(downloadFileMock).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('asks for no global error toast, since it shows the failure itself', async () => {
    answersWith({ data: undefined });
    await generate();

    expect(useQueryMock.mock.calls[0][0].context).toEqual({ suppressErrorToast: true });
  });

  it('falls back to its own sentence when the failure carries no server message', async () => {
    answersWith({ error: new CombinedError({ networkError: new Error('offline') }) });

    await generate();

    expect(text('alert')).toBe('Failed to fetch uniform format data. Please try again.');
  });

  it('downloads the files and stays open to list their warnings', async () => {
    const warnings = [
      'The software is not registered with the Israeli Tax Authority as bookkeeping software, so these files are not official files to hand in. Its registration number is written in them as zeros',
      'The journal lines of the period add up to debit 117.00 and credit 1117.00, because 1 of its charges have ledger records dated outside it',
      'Charge charge-2 (/charges/charge-2) has ledger records dated outside the period, so its journal lines in the period do not balance: debit 0.00, credit 1000.00',
    ];
    answersWith({ data: { uniformFormat: { bkmvdata: 'data', ini: 'ini', warnings } } });

    await generate();

    expect(downloadFileMock).toHaveBeenCalledTimes(1);
    expect([...document.querySelectorAll('[role="status"] li')].map(li => li.textContent)).toEqual(
      warnings,
    );
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('downloads the files and closes when there is nothing to warn about', async () => {
    answersWith({ data: { uniformFormat: { bkmvdata: 'data', ini: 'ini', warnings: [] } } });

    await generate();

    expect(downloadFileMock).toHaveBeenCalledTimes(1);
    expect(text('status')).toBe('');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
