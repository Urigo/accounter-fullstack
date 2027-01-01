import { beforeEach, expect, it, vi } from 'vitest';
import type { SuccessToast } from '../use-api-mutation.js';
import {
  outcomeTitle,
  useIssueMonthlyDocuments,
  type IssueOutcome,
} from '../use-issue-monthly-documents.js';

type Options = {
  select: (data: unknown) => IssueOutcome;
  successToast: (outcome: IssueOutcome, variables: unknown) => SuccessToast;
};
const { options, execute, notifyDocumentIssued } = vi.hoisted(() => ({
  options: { current: null as unknown },
  execute: vi.fn<() => Promise<unknown>>(),
  notifyDocumentIssued: vi.fn(),
}));
vi.mock('../use-api-mutation.js', () => ({
  useApiMutation: (given: unknown) => {
    options.current = given;
    return { fetching: false, execute };
  },
}));
vi.mock('../use-on-document-issued.js', () => ({ notifyDocumentIssued }));

beforeEach(() => void vi.clearAllMocks());

function toastFor(errors: string[] | null, count: number, unconfirmedCount = 0): SuccessToast {
  useIssueMonthlyDocuments();
  const { select, successToast } = options.current as Options;
  const answer = { issueGreenInvoiceDocuments: { success: true, errors, unconfirmedCount } };
  return successToast(select(answer), {
    generateDocumentsInfo: Array.from({ length: count }, () => ({})),
  });
}

it('says that some failed, though the server answers success', () => {
  expect(toastFor(null, 2)).toEqual({ description: 'Documents issued successfully' });
  expect(toastFor(['Acme: no email'], 3)).toEqual({
    variant: 'warning',
    title: '2 of 3 documents issued',
  });
  expect(toastFor(['a', 'b'], 2)).toEqual({ variant: 'error', title: 'No document was issued' });
});

it('never says that none was issued when one may have been', () => {
  const ONE = "It isn't known yet whether the document was issued";
  const SOME = "It isn't known yet which documents were issued";
  expect(toastFor(['a'], 1, 1)).toEqual({ variant: 'warning', title: ONE });
  expect(toastFor(['a', 'b'], 2, 1)).toEqual({ variant: 'warning', title: SOME });
  expect(toastFor(['a'], 3, 1)).toEqual({ variant: 'warning', title: SOME });
  expect(outcomeTitle(1, null)).toBe(ONE);
  expect(outcomeTitle(2, null)).toBe(SOME);
});

it('tells failures from an answer that never came, and has the lists read again after either', async () => {
  const { issueDocuments } = useIssueMonthlyDocuments();
  const outcome: IssueOutcome = { failures: ['Acme: no email'], unconfirmedCount: 0 };
  execute.mockResolvedValueOnce(outcome).mockResolvedValueOnce(undefined);
  await expect(issueDocuments({ generateDocumentsInfo: [] })).resolves.toBe(outcome);
  await expect(issueDocuments({ generateDocumentsInfo: [] })).resolves.toBeNull();
  expect(notifyDocumentIssued).toHaveBeenCalledTimes(2);
});
