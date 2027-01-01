import { act, type ReactElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { IssueDocumentFromContractModal } from '../../business/client/issue-document-from-contract-button.js';
import { IssueDocumentsModal } from '../issue-documents-modal.js';

// The two dialogs that bill contracts from elsewhere than the month's page. Neither sends anything
// by itself: what was prepared there goes to the review.

type Document = { description?: string; billing?: unknown };
type Review = { documents: Document[]; onClose: () => void; onSent: () => void };

const { query, review } = vi.hoisted(() => ({
  query: vi.fn(),
  review: { current: null as unknown },
}));
vi.mock('../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../relay/testing.js')).mockedSectionQuery(query),
}));
vi.mock('../../common/documents/issue-review/issue-review-dialog.js', () => ({
  IssueReviewDialog: (props: Review): null => {
    review.current = props;
    return null;
  },
}));
vi.mock('../../screens/documents/issue-documents/edit-issue-document-content.js', () => ({
  EditIssueDocumentContent: ({
    draft,
    onApprove,
    approveLabel,
  }: {
    draft: Document;
    onApprove: (draft: Document) => void;
    approveLabel?: string;
  }): ReactElement => (
    <button onClick={() => onApprove({ ...draft, description: 'Edited' })}>{approveLabel}</button>
  ),
}));

const draftOf = (contractId: string) => ({
  type: 'PROFORMA',
  currency: 'USD',
  description: `Plan of ${contractId}`,
  income: [{ price: 1000, quantity: 1, currency: 'USD', vatType: 'EXEMPT', description: 'Plan' }],
  billing: { contractId, issueMonth: '2026-12-01' },
});

const press = (name: string) =>
  act(async () => {
    const found = [...document.querySelectorAll('button')].find(
      button => button.textContent === name || button.getAttribute('aria-label') === name,
    );
    if (!found) {
      throw new Error(`No button ${name}`);
    }
    found.click();
  });
const reviewed = () => review.current as Review | null;

beforeEach(() => {
  review.current = null;
  query.mockImplementation(({ variables }: { variables: Record<string, unknown> }) => [
    {
      data: {
        periodicalDocumentDraftsByContracts: (
          (variables.contractIds as string[] | undefined) ?? [variables.contractId as string]
        ).map(draftOf),
      },
      fetching: false,
    },
  ]);
});

it('the contracts page has the chosen ones reviewed, each with what it bills', async () => {
  // One answer for the whole test: another would start the drafts over
  const [answer] = [query({ variables: { contractIds: ['c1', 'c2', 'c3'] } })];
  query.mockReturnValue(answer);
  const onClose = vi.fn();
  renderWithRouter(<IssueDocumentsModal contractIds={['c1', 'c2', 'c3']} onClose={onClose} />);
  await press('Remove document');
  expect(reviewed()).toBeNull();

  await press('Review 2 documents');
  expect(reviewed()?.documents.map(({ billing }) => billing)).toEqual([
    { contractId: 'c2', issueMonth: '2026-12-01' },
    { contractId: 'c3', issueMonth: '2026-12-01' },
  ]);

  await act(async () => reviewed()?.onClose());
  expect(onClose).not.toHaveBeenCalled();
  await press('Review 2 documents');
  await act(async () => reviewed()?.onSent());
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('a contract of a business has its document reviewed as it was edited', async () => {
  const answer = query({ variables: { contractId: 'c1' } });
  query.mockReturnValue(answer);
  renderWithRouter(<IssueDocumentFromContractModal contractId="c1" />);
  await press('Issue Document for Contract');
  await press('Review and issue');
  expect(reviewed()?.documents).toMatchObject([
    { description: 'Edited', billing: { contractId: 'c1' } },
  ]);

  await act(async () => reviewed()?.onSent());
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});
