import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithRouter } from '../../../../test-utils/render-with-router.js';
import { IssueDocumentScreen } from '../issue-document.js';

vi.mock('../../../common/documents/issue-document/index.js', () => ({
  GenerateDocument: (): ReactElement => <div data-testid="blank-form" />,
}));

vi.mock('../../../common/modals/preview-document-modal.js', () => ({
  PreviewDocumentModal: ({ chargeId, open }: { chargeId?: string; open?: boolean }): ReactElement => (
    <div data-testid="draft-dialog" data-charge-id={chargeId} data-open={String(open)} />
  ),
}));

vi.mock('../../../layout/page-layout.js', () => ({
  PageLayout: ({ children }: { children: ReactElement }): ReactElement => <>{children}</>,
}));

describe('IssueDocumentScreen', () => {
  it('opens the draft dialog for the charge named in the URL', () => {
    const { container } = renderWithRouter(<IssueDocumentScreen />, {
      initialEntries: ['/documents/issue-document?chargeId=charge-1'],
    });

    const dialog = container.querySelector('[data-testid="draft-dialog"]');
    expect(dialog?.getAttribute('data-charge-id')).toBe('charge-1');
    expect(dialog?.getAttribute('data-open')).toBe('true');
    expect(container.querySelector('[data-testid="blank-form"]')).not.toBeNull();
  });

  it('shows only the blank form without a charge', () => {
    const { container } = renderWithRouter(<IssueDocumentScreen />, {
      initialEntries: ['/documents/issue-document'],
    });

    expect(container.querySelector('[data-testid="draft-dialog"]')).toBeNull();
    expect(container.querySelector('[data-testid="blank-form"]')).not.toBeNull();
  });
});
