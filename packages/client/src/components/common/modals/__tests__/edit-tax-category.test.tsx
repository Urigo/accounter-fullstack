import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditTaxCategory } from '../edit-tax-category.js';

const { useFormQueryMock } = vi.hoisted(() => ({ useFormQueryMock: vi.fn() }));

vi.mock('../../../../relay/form-query.js', () => ({ useFormQuery: useFormQueryMock }));

/** The form has its own tests; here only what the modal hands it matters */
vi.mock('../../forms/tax-category-form.js', () => ({
  TaxCategoryForm: ({
    taxCategory,
    onSaved,
  }: {
    taxCategory: { id: string };
    onSaved: (id: string) => void;
  }): ReactElement => (
    <button type="button" onClick={() => onSaved(taxCategory.id)}>
      form for {taxCategory.id}
    </button>
  ),
}));

describe('EditTaxCategory', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useFormQueryMock.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const open = (onAdd?: (id: string) => void): void => {
    act(() => root.render(<EditTaxCategory taxCategoryId="tax-category-1" onAdd={onAdd} />));
    act(() => container.querySelector('button')!.click());
  };

  const buttonText = (): string[] =>
    [...document.body.querySelectorAll('button')].map(button => button.textContent ?? '');

  it('reads the category being edited', () => {
    useFormQueryMock.mockReturnValue({ data: undefined, fetching: true });

    open();

    expect(useFormQueryMock).toHaveBeenCalledWith(
      expect.anything(), { id: 'tax-category-1' },
    );
  });

  it('renders the form for the loaded category', () => {
    useFormQueryMock.mockReturnValue({ data: { taxCategory: { id: 'tax-category-1' } }, fetching: false });

    open();

    expect(buttonText()).toContain('form for tax-category-1');
  });

  it('reports the saved id and closes the dialog after a save', () => {
    useFormQueryMock.mockReturnValue({ data: { taxCategory: { id: 'tax-category-1' } }, fetching: false });
    const onAdd = vi.fn();
    open(onAdd);

    act(() =>
      [...document.body.querySelectorAll('button')]
        .find(button => button.textContent === 'form for tax-category-1')!
        .click(),
    );

    expect(onAdd).toHaveBeenCalledExactlyOnceWith('tax-category-1');
    expect(document.body.textContent).not.toContain('form for tax-category-1');
  });

  it('shows an error instead of a form when the query fails', () => {
    useFormQueryMock.mockReturnValue({ data: undefined, fetching: false, error: new Error('[GraphQL] not found') });

    open();

    expect(document.body.textContent).toContain("Couldn't load the tax category.");
    expect(buttonText().some(text => text.startsWith('form for'))).toBe(false);
  });

  it('shows an error instead of a form when no category came back', () => {
    useFormQueryMock.mockReturnValue({ data: { taxCategory: null }, fetching: false });

    open();

    expect(document.body.textContent).toContain("Couldn't load the tax category.");
  });
});
