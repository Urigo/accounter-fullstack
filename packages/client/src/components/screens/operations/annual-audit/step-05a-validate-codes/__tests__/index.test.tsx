import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AnnualAuditIrsCodeProblem,
  AnnualAuditSortCodeEntityKind,
  AnnualAuditStepStatus,
} from '@/gql/schema-types.js';
import type { StepStatus } from '../../step-base.js';
import type { SavedSteps } from '../../step-statuses.js';

const { useQueryMock, classifyMock, refetchMock, toastErrorMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  classifyMock: vi.fn<
    (args: {
      field: string;
      code: number;
      businessIds: string[];
      taxCategoryIds: string[];
      fromYear?: number;
    }) => Promise<{ failedIds: string[]; error?: string }>
  >(),
  refetchMock: vi.fn(),
  toastErrorMock: vi.fn(),
}));

vi.mock('../../../../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../../../../relay/testing.js')).mockedSectionQuery(useQueryMock),
}));

vi.mock('@/hooks/use-classify-entities.js', () => ({
  useClassifyEntities: () => ({ classify: classifyMock }),
}));

vi.mock('sonner', () => ({ toast: { error: toastErrorMock } }));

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
  yearBalance: 1000,
  closingBalance: 1000,
  blocking: true,
};
const CATEGORY = {
  id: 'category-a',
  name: 'Example expenses',
  kind: AnnualAuditSortCodeEntityKind.TaxCategory,
  sortCode: null,
  yearBalance: -250.5,
  closingBalance: -250.5,
  blocking: true,
};
const NO_IRS = {
  id: 'supplier-b',
  name: 'Supplier B',
  kind: AnnualAuditSortCodeEntityKind.Business,
  sortCode: 100,
  irsCode: null,
  irsCodeProblem: AnnualAuditIrsCodeProblem.NoIrsCode,
  yearBalance: 0,
  closingBalance: 0,
  blocking: false,
};
const DEFAULT_CATEGORY = {
  id: 'owner:2025:default-category',
  taxCategoryId: 'default-category',
  name: 'Not categorised',
  ledgerRecordCount: 3,
  charges: [
    { id: 'c1', chargeId: 'charge-1', invoiceDate: '2025-02-01', yearBalance: -80 },
    { id: 'c2', chargeId: 'charge-2', invoiceDate: '2025-08-01', yearBalance: 580 },
  ],
  yearBalance: 500,
  closingBalance: 500,
  blocking: true,
};

type Checks = {
  status?: AnnualAuditStepStatus;
  missingSortCode: unknown[];
  missingIrsCode: unknown[];
  defaultTaxCategory?: unknown;
};

async function render(
  { status, defaultTaxCategory = null, ...lists }: Checks,
  savedSteps: SavedSteps = [],
  queryError?: { message: string },
) {
  useQueryMock.mockReturnValue([
    queryError
      ? { data: undefined, error: queryError, fetching: false }
      : {
      data: {
        annualAuditSortCodeChecks: {
          id: 'owner:2025',
          status:
            status ??
            (lists.missingSortCode.length > 0
              ? AnnualAuditStepStatus.Pending
              : AnnualAuditStepStatus.Completed),
          defaultTaxCategory,
          ...lists,
        },
      },
      fetching: false,
    },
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
        savedSteps={savedSteps}
        onStatusChange={onStatusChange}
      />,
    );
  });
  return { container: container!, onStatusChange };
}

const lastStatus = (onStatusChange: ReturnType<typeof vi.fn>) =>
  onStatusChange.mock.calls.at(-1)?.[1];

describe('deriveSortCodeStepStatus', () => {
  it('follows the status the server derives', () => {
    const base = { adminBusinessId: 'owner', fetching: false, failed: false };
    const completed = AnnualAuditStepStatus.Completed;
    expect(deriveSortCodeStepStatus({ ...base, serverStatus: completed })).toBe('completed');
    expect(
      deriveSortCodeStepStatus({ ...base, serverStatus: AnnualAuditStepStatus.Pending }),
    ).toBe('pending');
    expect(deriveSortCodeStepStatus({ ...base, serverStatus: undefined })).toBe('blocked');
    expect(deriveSortCodeStepStatus({ ...base, fetching: true, serverStatus: undefined })).toBe(
      'loading',
    );
    expect(deriveSortCodeStepStatus({ ...base, failed: true, serverStatus: completed })).toBe(
      'blocked',
    );
    expect(
      deriveSortCodeStepStatus({ ...base, adminBusinessId: undefined, serverStatus: completed }),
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
    // each with its year balance
    expect(rows[0].textContent).toContain('-250.50');
    expect(rows[1].textContent).toContain('1,000.00');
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
      // from the audited year on, so the reports of earlier years keep their classification
      fromYear: 2025,
    });
    expect(classifyMock).toHaveBeenNthCalledWith(2, {
      field: 'sortCode',
      code: 100,
      businessIds: ['supplier-a'],
      taxCategoryIds: [],
      fromYear: 2025,
    });
    expect(refetchMock).toHaveBeenCalledTimes(2);
  });

  it('marks a missing IRS code with a closing balance as blocking', async () => {
    const { container, onStatusChange } = await render({
      status: AnnualAuditStepStatus.Pending,
      missingSortCode: [],
      missingIrsCode: [{ ...NO_IRS, yearBalance: 0, closingBalance: 300, blocking: true }],
    });

    expect(lastStatus(onStatusChange)).toBe('pending');
    const irsSection = container.querySelector('section[aria-label="Missing IRS codes"]')!;
    // an opening balance with no postings in the year still blocks
    expect(irsSection.textContent).toContain('Year 0.00 · All years to year end 300.00');
    expect(irsSection.textContent).toContain('No IRS code');
    expect(irsSection.textContent).toContain('Blocks');
  });

  it('reports the default category apart, with links to its charges and no sort code picker', async () => {
    const { container, onStatusChange } = await render({
      status: AnnualAuditStepStatus.Pending,
      missingSortCode: [],
      missingIrsCode: [],
      defaultTaxCategory: DEFAULT_CATEGORY,
    });

    expect(lastStatus(onStatusChange)).toBe('pending');
    const section = container.querySelector('section[aria-label="Default tax category"]')!;
    expect(section.textContent).toContain('3 ledger records post to the default category');
    expect(section.textContent).toContain('Blocks');
    expect(section.textContent).toContain('500.00');
    const links = Array.from(section.querySelectorAll('a'));
    expect(links.map(a => a.getAttribute('href'))).toEqual([
      '/charges/charge-1',
      '/charges/charge-2',
      '/tax-categories/default-category/ledger',
    ]);
    // each charge by its date and its amount on the default category, the minus kept left-to-right
    expect(links[0].textContent).toBe('01/02/25 · -80.00');
    expect(links[0].querySelector('bdi')?.getAttribute('dir')).toBe('ltr');
    expect(section.querySelector('[data-testid="pick-sort-code"]')).toBeNull();
  });

  it('only warns about the default category when its postings net to zero', async () => {
    const { container, onStatusChange } = await render({
      missingSortCode: [],
      missingIrsCode: [],
      defaultTaxCategory: {
        ...DEFAULT_CATEGORY,
        yearBalance: 0,
        closingBalance: 0,
        blocking: false,
      },
    });

    expect(lastStatus(onStatusChange)).toBe('completed');
    const section = container.querySelector('section[aria-label="Default tax category"]')!;
    expect(section.textContent).toContain('Warning');
    expect(section.textContent).toContain('net to zero');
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
    expect(irsSection.textContent).toContain('Warning');
    expect(container.querySelectorAll('[data-testid="pick-sort-code"]')).toHaveLength(0);
  });

  it('names an IRS code that is not a 6111 line', async () => {
    const { container } = await render({
      status: AnnualAuditStepStatus.Pending,
      missingSortCode: [],
      missingIrsCode: [
        {
          ...NO_IRS,
          irsCode: 1000,
          irsCodeProblem: AnnualAuditIrsCodeProblem.NotAReportLine,
          yearBalance: 50,
          closingBalance: 50,
          blocking: true,
        },
      ],
    });
    const irsSection = container.querySelector('section[aria-label="Missing IRS codes"]')!;
    expect(irsSection.textContent).toContain('IRS code 1000 is not a 6111 line');
  });

  it('tells the user when an inline save fails, and still refetches', async () => {
    classifyMock.mockResolvedValue({ failedIds: ['supplier-a'], error: 'Not allowed' });
    const { container } = await render({ missingSortCode: [SUPPLIER], missingIrsCode: [] });

    const picker = container.querySelector<HTMLButtonElement>('[data-testid="pick-sort-code"]')!;
    await act(async () => picker.click());

    expect(toastErrorMock).toHaveBeenCalledWith('Error', {
      description: 'The sort code of Supplier A was not saved: Not allowed',
    });
    expect(refetchMock).toHaveBeenCalledTimes(1);
  });

  it("shows the server's reason when the ledger lock refuses an inline save", async () => {
    classifyMock.mockResolvedValue({
      failedIds: ['supplier-a'],
      error: 'The ledger is locked for 2025: reopen it before changing this classification',
    });
    const { container } = await render({ missingSortCode: [SUPPLIER], missingIrsCode: [] });
    expect(container.textContent).toContain('applies from 2025 on');

    const picker = container.querySelector<HTMLButtonElement>('[data-testid="pick-sort-code"]')!;
    await act(async () => picker.click());

    expect(toastErrorMock).toHaveBeenCalledWith('Error', {
      description:
        'The sort code of Supplier A was not saved: The ledger is locked for 2025: reopen it before changing this classification',
    });
    // the list is read again, so it still shows the account
    expect(refetchMock).toHaveBeenCalledTimes(1);
  });

  it('is blocked and says so when the check cannot be loaded', async () => {
    const { container, onStatusChange } = await render(
      { missingSortCode: [], missingIrsCode: [] },
      [],
      { message: 'Network error' },
    );
    expect(lastStatus(onStatusChange)).toBe('blocked');
    expect(container.textContent).toContain('The sort code check could not be loaded');
    expect(container.textContent).toContain('Network error');
  });

  it('keeps a manual status saved with a note over the derived one', async () => {
    const { container, onStatusChange } = await render(
      { missingSortCode: [SUPPLIER], missingIrsCode: [] },
      [
        {
          id: 'owner:2025:5a',
          stepId: '5a',
          status: AnnualAuditStepStatus.Completed,
          notes: 'Reviewed by hand',
          evidence: null,
        },
      ],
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
