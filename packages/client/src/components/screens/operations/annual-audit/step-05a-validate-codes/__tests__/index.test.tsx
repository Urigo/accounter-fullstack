import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnnualAuditSortCodeEntityKind, AnnualAuditStepStatus } from '@/gql/graphql.js';
import type { StepStatus } from '../../step-base.js';

const { useQueryMock, classifyMock, refetchMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  classifyMock: vi.fn<
    (args: {
      field: string;
      code: number;
      businessIds: string[];
      taxCategoryIds: string[];
    }) => Promise<{ failedIds: string[]; error?: string }>
  >(),
  refetchMock: vi.fn(),
}));

vi.mock('urql', () => ({ useQuery: useQueryMock }));

vi.mock('@/hooks/use-classify-entities.js', () => ({
  useClassifyEntities: () => ({ classify: classifyMock }),
}));

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

// A button per picker that picks sort code 100
vi.mock('@/components/common/inputs/sort-code-select.js', () => ({
  SortCodeSelect: ({ onChange }: { onChange: (value: number | null) => void }) =>
    React.createElement('button', { 'data-testid': 'pick-sort-code', onClick: () => onChange(100) }),
}));

vi.mock('../../approval-control.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../approval-control.js')>()),
  ApprovalControl: () => null,
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

import { BUSINESSES_FILTER_PARAM } from '@/components/businesses/businesses-filters/constants.js';
import { businessesPageFilterSchema } from '@/components/businesses/businesses-filters/schema.js';
import { decodeFilters } from '@/router/routes.js';
import { deriveSortCodeStepStatus, Step05aValidateCodes } from '../index.js';

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
  vi.clearAllMocks();
});

const SUPPLIER = {
  id: 'supplier-a',
  name: 'Supplier A',
  kind: AnnualAuditSortCodeEntityKind.Business,
  sortCode: null,
};
const CATEGORY = {
  id: 'category-a',
  name: 'Example expenses',
  kind: AnnualAuditSortCodeEntityKind.TaxCategory,
  sortCode: null,
};
const NO_IRS = {
  id: 'supplier-b',
  name: 'Supplier B',
  kind: AnnualAuditSortCodeEntityKind.Business,
  sortCode: 100,
};

async function render(
  checks: { missingSortCode: unknown[]; missingIrsCode: unknown[] },
  manualData: { stepId: string; status: AnnualAuditStepStatus; notes: string | null }[] = [],
) {
  useQueryMock.mockReturnValue([
    { data: { annualAuditSortCodeChecks: { id: 'owner:2025', ...checks } }, fetching: false },
    refetchMock,
  ]);
  const onStatusChange = vi.fn<(id: string, status: StepStatus) => void>();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(
      <Step05aValidateCodes
        id="5a"
        title="Validate Tax Categories & Business Codes"
        year={2025}
        adminBusinessId="owner"
        manualData={manualData as never}
        onStatusChange={onStatusChange}
      />,
    );
  });
  return { container: container!, onStatusChange };
}

const lastStatus = (onStatusChange: ReturnType<typeof vi.fn>) =>
  onStatusChange.mock.calls.at(-1)?.[1];

describe('deriveSortCodeStepStatus', () => {
  it('is completed only when no account lacks a sort code', () => {
    const base = { adminBusinessId: 'owner', fetching: false, failed: false };
    expect(deriveSortCodeStepStatus({ ...base, missingSortCodeCount: 0 })).toBe('completed');
    expect(deriveSortCodeStepStatus({ ...base, missingSortCodeCount: 2 })).toBe('pending');
    expect(deriveSortCodeStepStatus({ ...base, missingSortCodeCount: undefined })).toBe('blocked');
    expect(
      deriveSortCodeStepStatus({ ...base, fetching: true, missingSortCodeCount: undefined }),
    ).toBe('loading');
    expect(deriveSortCodeStepStatus({ ...base, failed: true, missingSortCodeCount: 0 })).toBe(
      'blocked',
    );
    expect(
      deriveSortCodeStepStatus({ ...base, adminBusinessId: undefined, missingSortCodeCount: 0 }),
    ).toBe('blocked');
  });
});

describe('Step05aValidateCodes', () => {
  it('queries the audited year and lists the accounts without a sort code, linked to their pages', async () => {
    const { container, onStatusChange } = await render({
      missingSortCode: [CATEGORY, SUPPLIER],
      missingIrsCode: [],
    });

    expect(useQueryMock).toHaveBeenCalledWith(
      expect.objectContaining({ variables: { ownerId: 'owner', year: 2025 }, pause: false }),
    );
    expect(lastStatus(onStatusChange)).toBe('pending');
    expect(container.textContent).toContain('2 without a sort code');

    const section = container.querySelector('section[aria-label="Missing sort codes"]')!;
    const rows = Array.from(section.querySelectorAll('li'));
    expect(rows.map(row => row.getAttribute('data-entity-id'))).toEqual([
      'category-a',
      'supplier-a',
    ]);
    expect(rows.map(row => row.querySelector('a')?.getAttribute('href'))).toEqual([
      '/tax-categories/category-a',
      '/businesses/supplier-a',
    ]);
  });

  it('sets a sort code inline, on the right kind of entity, and refetches the check', async () => {
    classifyMock.mockResolvedValue({ failedIds: [] });
    const { container } = await render({ missingSortCode: [CATEGORY, SUPPLIER], missingIrsCode: [] });

    const [categoryPicker, supplierPicker] = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[data-testid="pick-sort-code"]'),
    );
    await act(async () => categoryPicker.click());
    await act(async () => supplierPicker.click());

    expect(classifyMock).toHaveBeenNthCalledWith(1, {
      field: 'sortCode',
      code: 100,
      businessIds: [],
      taxCategoryIds: ['category-a'],
    });
    expect(classifyMock).toHaveBeenNthCalledWith(2, {
      field: 'sortCode',
      code: 100,
      businessIds: ['supplier-a'],
      taxCategoryIds: [],
    });
    expect(refetchMock).toHaveBeenCalledWith({ requestPolicy: 'network-only' });
  });

  it('is completed when every account has a sort code, and lists missing IRS codes without blocking', async () => {
    const { container, onStatusChange } = await render({
      missingSortCode: [],
      missingIrsCode: [NO_IRS],
    });

    expect(lastStatus(onStatusChange)).toBe('completed');
    const irsSection = container.querySelector('section[aria-label="Missing IRS codes"]')!;
    expect(irsSection.textContent).toContain('Supplier B');
    expect(irsSection.textContent).toContain('sort code 100');
    expect(container.querySelectorAll('[data-testid="pick-sort-code"]')).toHaveLength(0);
  });

  it('keeps a manual status saved with a note over the derived one', async () => {
    const { container, onStatusChange } = await render(
      { missingSortCode: [SUPPLIER], missingIrsCode: [] },
      [{ stepId: '5a', status: AnnualAuditStepStatus.Completed, notes: 'Reviewed by hand' }],
    );

    expect(lastStatus(onStatusChange)).toBe('completed');
    expect(container.textContent).toContain('Manual override');
    expect(container.textContent).toContain('Reviewed by hand');
  });

  it('keeps the links to the year-filtered directories', async () => {
    const { container } = await render({ missingSortCode: [], missingIrsCode: [] });

    const links = Array.from(container.querySelectorAll('a')).filter(link =>
      link.textContent?.startsWith('Review'),
    );
    const [taxCategoriesHref, businessesHref] = links.map(link => link.getAttribute('href') ?? '');
    expect(taxCategoriesHref).toBe('/tax-categories?usedInYear=2025');
    const businessesUrl = new URL(businessesHref, 'http://localhost');
    expect(
      decodeFilters(businessesUrl.searchParams.get(BUSINESSES_FILTER_PARAM), businessesPageFilterSchema),
    ).toEqual({ usedInYear: 2025 });
  });
});
