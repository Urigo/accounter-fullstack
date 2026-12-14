import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

const { markDoneMock, useAnnualAuditStepMock } = vi.hoisted(() => {
  const markDoneMock = vi.fn();
  return {
    markDoneMock,
    useAnnualAuditStepMock: vi.fn((_options: { stepId: string; year: number }) => ({
      status: 'pending',
      saving: false,
      fetchingStatus: false,
      handleMarkDone: markDoneMock,
      handleUnmark: vi.fn(),
    })),
  };
});

vi.mock('../../../../../../hooks/use-annual-audit-step.js', () => ({
  useAnnualAuditStep: useAnnualAuditStepMock,
}));

vi.mock('../../step-base.js', () => ({
  BaseStepCard: ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', null, children),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

import { BUSINESSES_FILTER_PARAM } from '@/components/businesses/businesses-filters/constants.js';
import { businessesPageFilterSchema } from '@/components/businesses/businesses-filters/schema.js';
import { decodeFilters } from '@/router/routes.js';
import { Step05aValidateCodes } from '../index.js';

describe('Step05aValidateCodes', () => {
  it('links to the tax categories and businesses used in the year, and can be marked done', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <Step05aValidateCodes
          id="5a"
          title="Validate Tax Categories & Business Codes"
          year={2025}
          adminBusinessId="owner"
          manualData={[]}
        />,
      );
    });

    // The status is saved under the step's own id
    expect(useAnnualAuditStepMock).toHaveBeenCalledWith(
      expect.objectContaining({ stepId: '5a', year: 2025 }),
    );

    const links = Array.from(container.querySelectorAll('a'));
    expect(links.map(link => link.textContent)).toEqual([
      'Review Tax Categories',
      'Review Businesses',
    ]);
    const [taxCategoriesHref, businessesHref] = links.map(link => link.getAttribute('href') ?? '');
    expect(taxCategoriesHref).toBe('/tax-categories?usedInYear=2025');
    const businessesUrl = new URL(businessesHref, 'http://localhost');
    expect(businessesUrl.pathname).toBe('/businesses');
    expect(
      decodeFilters(businessesUrl.searchParams.get(BUSINESSES_FILTER_PARAM), businessesPageFilterSchema),
    ).toEqual({ usedInYear: 2025 });
    for (const link of links) {
      expect(link.getAttribute('target')).toBe('_blank');
    }

    const markDone = Array.from(container.querySelectorAll('button')).find(
      button => button.textContent === 'Mark as Done',
    );
    expect(markDone).toBeDefined();
    await act(async () => markDone?.click());
    expect(markDoneMock).toHaveBeenCalledTimes(1);

    await act(async () => root.unmount());
    container.remove();
  });
});
