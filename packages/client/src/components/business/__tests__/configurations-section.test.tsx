import type { UseUpdateBusinessMutation } from '../../../relay/__generated__/UseUpdateBusinessMutation.graphql.js';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatIrsCode } from '../../../helpers/irs-codes.js';
import { UserContext, type UserInfo } from '../../../providers/user-context.js';
import type { ConfigurationsSection_business$key } from '../../../relay/__generated__/ConfigurationsSection_business.graphql.js';
import { fragmentKey } from '../../../relay/testing.js';
import { ConfigurationsSection } from '../configurations-section.js';

/**
 * The IRS code of the business configuration: a business follows its sort code's default IRS code
 * unless it sets its own, and the form says which, flags an own code that repeats the default,
 * and clears it on request.
 */

const { updateBusinessMock, sortCodesMock } = vi.hoisted(() => ({
  updateBusinessMock: vi.fn<(variables: UseUpdateBusinessMutation['variables']) => Promise<unknown>>(),
  sortCodesMock: {
    current: [] as Array<{ id: string; key: number; name: string; defaultIrsCode: number | null }>,
  },
}));

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));

vi.mock('../../../hooks/use-update-business.js', () => ({
  useUpdateBusiness: () => ({ fetching: false, updateBusiness: updateBusinessMock }),
}));

vi.mock('../../../hooks/use-get-tags.js', () => ({
  useGetTags: () => ({ fetching: false, selectableTags: [], tags: [] }),
}));

vi.mock('../../../hooks/use-get-sort-codes.js', () => ({
  useGetSortCodes: () => ({
    fetching: false,
    refresh: vi.fn(),
    sortCodes: sortCodesMock.current,
    selectableSortCodes: [],
  }),
}));

vi.mock('../../clients/modify-client-dialog.js', () => ({
  ModifyClientDialog: (): ReactElement => <span />,
}));

vi.mock('../../common/index.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  /** Picks a sort code the way the real select does once the sort codes are loaded */
  SortCodeSelect: ({
    value,
    onChange,
  }: {
    value?: string | number | null;
    onChange: (value: number, sortCode: unknown) => void;
  }): ReactElement => (
    <>
      <span data-testid="sort-code-select">{value}</span>
      <button
        type="button"
        data-testid="pick-sort-code"
        onClick={() =>
          onChange(900, { id: 'sort-code-2', key: 900, name: 'Travel', defaultIrsCode: 2500 })
        }
      />
      <button
        type="button"
        data-testid="pick-sort-code-without-default"
        onClick={() =>
          onChange(950, { id: 'sort-code-3', key: 950, name: 'Other', defaultIrsCode: null })
        }
      />
    </>
  ),
  TaxCategorySelect: (): ReactElement => <span />,
  MultiSelect: (): ReactElement => <span />,
  SimilarChargesByBusinessModal: (): null => null,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const userContext = {
  context: { adminBusinessId: 'admin-business' },
} as unknown as UserInfo;

const sortCodes = [
  { id: 'sort-code-1', key: 880, name: 'Supplies', defaultIrsCode: 2400 },
  { id: 'sort-code-2', key: 900, name: 'Travel', defaultIrsCode: 2500 },
  { id: 'sort-code-3', key: 950, name: 'Other', defaultIrsCode: null },
];

function business(irsCode: number | null): ConfigurationsSection_business$key {
  return fragmentKey<ConfigurationsSection_business$key>({
    __typename: 'LtdFinancialEntity',
    id: 'business-1',
    pcn874RecordType: null,
    irsCode,
    isActive: true,
    ownerId: 'owner-1',
    optionalVAT: false,
    exemptDealer: false,
    isReceiptEnough: false,
    isDocumentsOptional: false,
    sortCode: { id: 'sort-code-1', key: 880, defaultIrsCode: 2400 },
    taxCategory: null,
    suggestions: null,
    clientInfo: null,
  });
}

describe('ConfigurationsSection IRS code', () => {
  const refetchBusiness = vi.fn();
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    updateBusinessMock.mockReset().mockResolvedValue({ id: 'business-1' });
    sortCodesMock.current = sortCodes;
    refetchBusiness.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (irsCode: number | null): void =>
    act(() =>
      root.render(
        <UserContext.Provider value={{ userContext, setUserContext: vi.fn() }}>
          <ConfigurationsSection business={business(irsCode)} refetchBusiness={refetchBusiness} />
        </UserContext.Provider>,
      ),
    );

  const note = (): HTMLElement | null =>
    container.querySelector<HTMLElement>('[data-testid="irs-code-source"]');

  const submit = async (): Promise<void> => {
    await act(async () => {
      container
        .querySelector('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
  };

  it("says the IRS code is derived from the sort code's default when the business has none", () => {
    render(null);

    expect(note()?.dataset.source).toBe('derived');
    expect(note()?.textContent).toBe(
      `Derived from sort code Supplies (880): ${formatIrsCode(2400)}`,
    );
  });

  it("names the sort code's default that a different IRS code overrides", () => {
    render(2300);

    expect(note()?.dataset.source).toBe('override');
    expect(note()?.textContent).toContain(formatIrsCode(2400));
  });

  it('flags a redundant override, and clears it on save', async () => {
    render(2400);
    expect(note()?.dataset.source).toBe('redundant');

    act(() => note()!.querySelector('button')!.click());
    expect(note()?.dataset.source).toBe('derived');

    await submit();
    expect(updateBusinessMock).toHaveBeenCalledWith(
      expect.objectContaining({
        businessId: 'business-1',
        fields: expect.objectContaining({ irsCode: null }),
      }),
    );
  });

  it("keeps the business's own IRS code when a sort code with another default is picked", async () => {
    render(2300);

    act(() =>
      container.querySelector<HTMLButtonElement>('[data-testid="pick-sort-code"]')!.click(),
    );

    expect(note()?.dataset.source).toBe('override');
    expect(note()?.textContent).toContain(formatIrsCode(2500));
    await submit();
    const { fields } = updateBusinessMock.mock.calls[0]![0];
    expect(fields).toMatchObject({ sortCode: 900 });
    // untouched, so the update leaves it out and the server keeps it
    expect(fields.irsCode).toBeUndefined();
  });

  it("leaves a stored copy of the previous sort code's default for the user to clear", async () => {
    render(2400);

    act(() =>
      container
        .querySelector<HTMLButtonElement>('[data-testid="pick-sort-code-without-default"]')!
        .click(),
    );

    await submit();
    const { fields } = updateBusinessMock.mock.calls[0]![0];
    expect(fields).toMatchObject({ sortCode: 950 });
    expect(fields.irsCode).toBeUndefined();
  });

  it('reads the business again after a save of its description, with no similar charges to show', async () => {
    render(null);
    const description = container.querySelector<HTMLInputElement>(
      'input[name="description"], textarea[name="description"]',
    )!;
    await act(async () => {
      const prototype = Object.getPrototypeOf(description) as object;
      Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(description, 'Office rent');
      description.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await submit();
    expect(updateBusinessMock.mock.calls[0]![0].fields).toMatchObject({
      suggestions: { description: 'Office rent' },
    });
    expect(refetchBusiness).toHaveBeenCalledTimes(1);
  });

  it('does not read it again when the save failed', async () => {
    updateBusinessMock.mockResolvedValue(undefined);
    render(2400);
    act(() => note()!.querySelector('button')!.click());
    await submit();
    expect(updateBusinessMock).toHaveBeenCalled();
    expect(refetchBusiness).not.toHaveBeenCalled();
  });

  it('keeps a deliberate override when the new sort code has no default', async () => {
    render(2300);

    act(() =>
      container
        .querySelector<HTMLButtonElement>('[data-testid="pick-sort-code-without-default"]')!
        .click(),
    );

    expect(note()).toBeNull();
    await submit();
    const { fields } = updateBusinessMock.mock.calls[0]![0];
    expect(fields).toMatchObject({ sortCode: 950 });
    expect(fields).not.toHaveProperty('irsCode', null);
  });
});
