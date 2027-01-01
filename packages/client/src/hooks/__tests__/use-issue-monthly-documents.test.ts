import { expect, it, vi } from 'vitest';
import type { SuccessToast } from '../use-api-mutation.js';
import { useIssueMonthlyDocuments } from '../use-issue-monthly-documents.js';

type Options = {
  select: (data: unknown) => string[];
  successToast: (failures: string[], variables: unknown) => SuccessToast;
};
const { options } = vi.hoisted(() => ({ options: { current: null as unknown } }));
vi.mock('../use-api-mutation.js', () => ({
  useApiMutation: (given: unknown) => {
    options.current = given;
    return { fetching: false, execute: vi.fn() };
  },
}));

function toastFor(errors: string[] | null, count: number): SuccessToast {
  useIssueMonthlyDocuments();
  const { select, successToast } = options.current as Options;
  return successToast(select({ issueGreenInvoiceDocuments: { success: true, errors } }), {
    generateDocumentsInfo: Array.from({ length: count }, () => ({})),
  });
}

it('says which documents failed, though the server answers success', () => {
  expect(toastFor(null, 2)).toEqual({ description: 'Documents issued successfully' });
  expect(toastFor(['Acme: no email'], 3)).toMatchObject({
    variant: 'warning',
    title: '2 of 3 documents issued',
    description: 'Acme: no email',
  });
  expect(toastFor(['a', 'b'], 2)).toMatchObject({
    variant: 'error',
    title: 'No document was issued',
  });
});
