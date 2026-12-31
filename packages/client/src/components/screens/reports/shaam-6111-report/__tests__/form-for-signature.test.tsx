import React from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import { Shaam6111ReportContent } from '../shaam-6111-report-content.js';

const BUSINESS_ID = '11111111-1111-4111-8111-111111111111';

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));
// only the buttons above the tabs are under test
vi.mock('../header-tab.js', () => ({ HeaderTab: () => null }));
vi.mock('../profit-and-loss-tab.js', () => ({ ProfitAndLossTab: () => null }));
vi.mock('../tax-adjustment-tab.js', () => ({ TaxAdjustmentTab: () => null }));
vi.mock('../balance-sheet-tab.js', () => ({ BalanceSheetTab: () => null }));

afterEach(cleanup);

const renderReport = (validation: object) =>
  render(
    <MemoryRouter>
      <Shaam6111ReportContent
        {...({ data: {}, validation } as unknown as Pick<
          React.ComponentProps<typeof Shaam6111ReportContent>,
          'data' | 'validation'
        >)}
        companyName="Example Ltd"
        selectedBusiness={BUSINESS_ID}
        selectedYear="2025"
        taxAdjustmentOverrides={[]}
      />
    </MemoryRouter>,
  );

describe('the button of the form for signature', () => {
  it('opens the form of the report’s year and business', async () => {
    const el = await renderReport({ isValid: true, issues: [] });
    expect(
      el.querySelector('[data-testid="form-for-signature-link"]')!.getAttribute('href'),
    ).toBe(`/reports/shaam-6111/signature?year=2025&businessId=${BUSINESS_ID}`);
  });

  it('is disabled while an error blocks the file, and says why', async () => {
    const issues = [{ severity: 'ERROR', message: 'Audit opinion is not set', path: null }];
    const el = await renderReport({ isValid: false, issues });
    expect(el.querySelector('[data-testid="form-for-signature-link"]')).toBeNull();
    const button = [...el.querySelectorAll('button')].find(({ textContent }) =>
      textContent.includes('Form for signature'),
    )!;
    expect(button.disabled).toBe(true);
    expect(button.parentElement!.title).toBe('Resolve the blocking issues to download the file');
  });
});
