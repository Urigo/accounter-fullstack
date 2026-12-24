import type { UseUpdateBusinessMutation } from '../../../../relay/__generated__/UseUpdateBusinessMutation.graphql.js';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserContext, type UserInfo } from '../../../../providers/user-context.js';
import { AddBusinessPhraseDialog } from '../add-business-phrase-dialog.js';

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const { useQueryMock, updateBusinessMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  updateBusinessMock: vi.fn<(variables: UseUpdateBusinessMutation['variables']) => Promise<unknown>>(),
}));

vi.mock('../../../../relay/form-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useFormQuery: (await import('../../../../relay/testing.js')).mockedFormQuery(useQueryMock),
}));

vi.mock('@/hooks/use-update-business.js', () => ({
  useUpdateBusiness: () => ({ fetching: false, updateBusiness: updateBusinessMock }),
}));

const OWNER_ID = 'owner-1';

let root: Root | null = null;

beforeEach(() => {
  useQueryMock.mockReset();
  updateBusinessMock.mockReset();
  updateBusinessMock.mockResolvedValue({ id: 'b-1', name: 'Acme' });
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

function mockBusiness(business: Record<string, unknown>): void {
  useQueryMock.mockReturnValue([{ data: { business }, fetching: false, error: undefined }]);
}

function render(
  onOpenChange: (open: boolean) => void = vi.fn(),
  description = 'ACME LTD 1234',
): void {
  const userContext = { context: { adminBusinessId: OWNER_ID } } as unknown as UserInfo;
  const container = document.createElement('div');
  document.body.append(container);
  act(() => {
    root = createRoot(container);
    root.render(
      <UserContext.Provider value={{ userContext, setUserContext: vi.fn() }}>
        <AddBusinessPhraseDialog
          businessId="b-1"
          description={description}
          open
          onOpenChange={onOpenChange}
        />
      </UserContext.Provider>,
    );
  });
}

function input(): HTMLInputElement {
  return document.querySelector<HTMLInputElement>('#business-phrase-input')!;
}

function buttonByText(text: string): HTMLButtonElement {
  const button = Array.from(document.querySelectorAll('button')).find(b =>
    b.textContent?.includes(text),
  );
  if (!button) {
    throw new Error(`No button "${text}"`);
  }
  return button;
}

function typeInto(element: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    setter.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('AddBusinessPhraseDialog', () => {
  it('offers the description and appends it to the existing phrases', async () => {
    mockBusiness({
      __typename: 'LtdFinancialEntity',
      id: 'b-1',
      name: 'Acme',
      suggestions: { phrases: ['ACME CORP'] },
    });
    const onOpenChange = vi.fn();
    render(onOpenChange, '  ACME LTD 1234  ');

    expect(input().value).toBe('ACME LTD 1234');
    expect(document.body.textContent).toContain('ACME CORP');

    typeInto(input(), 'ACME LTD');
    await act(async () => {
      buttonByText('Add phrase').click();
    });

    expect(updateBusinessMock).toHaveBeenCalledWith({
      businessId: 'b-1',
      ownerId: OWNER_ID,
      fields: { suggestions: { phrases: ['ACME CORP', 'ACME LTD'] } },
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('blocks a phrase an existing one already covers', () => {
    mockBusiness({
      __typename: 'LtdFinancialEntity',
      id: 'b-1',
      name: 'Acme',
      suggestions: { phrases: ['ACME'] },
    });
    render();

    expect(document.body.textContent).toContain('already covered by "ACME"');
    expect(buttonByText('Add phrase').disabled).toBe(true);
  });

  it('closes without saving on Skip', () => {
    mockBusiness({ __typename: 'LtdFinancialEntity', id: 'b-1', name: 'Acme', suggestions: null });
    const onOpenChange = vi.fn();
    render(onOpenChange);

    act(() => buttonByText('Skip').click());

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(updateBusinessMock).not.toHaveBeenCalled();
  });

  it('closes by itself for a counterparty that has no phrases', () => {
    mockBusiness({ __typename: 'TaxCategory', id: 'b-1', name: 'Rent' });
    const onOpenChange = vi.fn();
    render(onOpenChange);

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
