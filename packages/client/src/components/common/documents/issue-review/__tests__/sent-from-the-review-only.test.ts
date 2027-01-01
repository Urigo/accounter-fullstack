import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, it } from 'vitest';

/**
 * Issuing a document emails it to a client, and cannot be taken back. So a person looks at it first,
 * in one of two dialogs, which check it with the server and take one press. Whatever else wants to
 * issue one opens a dialog (`IssueReviewDialog`, or `GenerateDocument` with its form), and never
 * sends it by itself.
 */
const SRC = join(import.meta.dirname, '../../../../..');

const sources = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter(path => /\.tsx?$/.test(path) && !/__tests__|__generated__|^gql|i18n/.test(path))
  .map(path => ({ path, text: readFileSync(join(SRC, path), 'utf8') }));

const filesWith = (pattern: RegExp): string[] =>
  sources
    .filter(({ text }) => pattern.test(text))
    .map(({ path }) => relative('.', path).replaceAll('\\', '/'))
    .sort();

it('documents are issued by two hooks, and each hook is used by its dialog alone', () => {
  expect(filesWith(/\bissueGreenInvoiceDocuments?\(/)).toEqual([
    'hooks/use-issue-document.ts',
    'hooks/use-issue-monthly-documents.ts',
  ]);
  expect(filesWith(/import \{[^}]*\buseIssueMonthlyDocuments\b/)).toEqual([
    'components/common/documents/issue-review/issue-review-dialog.tsx',
  ]);
  expect(filesWith(/import \{[^}]*\buseIssueDocument\b/)).toEqual([
    'components/common/documents/issue-document/index.tsx',
  ]);
});
