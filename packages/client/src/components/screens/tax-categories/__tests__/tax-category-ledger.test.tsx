import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaxCategoryLedger } from '../tax-category-ledger.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { ledgerMock } = vi.hoisted(() => ({
  ledgerMock: vi.fn<(props: { businessId?: string }) => void>(),
}));

vi.mock('../../../business-ledger/business-ledger-single.js', () => ({
  BusinessLedgerRecordsSingle: (props: { businessId?: string }): ReactNode => {
    ledgerMock(props);
    return <div data-testid="ledger-single" />;
  },
}));

describe('TaxCategoryLedger', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    ledgerMock.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('hands the route param to the ledger summary as businessId', () => {
    act(() =>
      root.render(
        <MemoryRouter initialEntries={['/tax-categories/tax-category-1/ledger']}>
          <Routes>
            <Route path="/tax-categories/:taxCategoryId/ledger" element={<TaxCategoryLedger />} />
          </Routes>
        </MemoryRouter>,
      ),
    );

    expect(ledgerMock).toHaveBeenCalledWith({ businessId: 'tax-category-1' });
    expect(container.querySelector('[data-testid="ledger-single"]')).not.toBeNull();
  });
});
