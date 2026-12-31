import { act, createRef, type Dispatch, type SetStateAction } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NewBranchDialog, type NewBranchDialogRef } from '../dialogs/new-branch-dialog.js';
import type { CustomData, FlatNode } from '../utils/types.js';

type SetTree = Dispatch<SetStateAction<FlatNode<CustomData>[]>>;

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
});

function renderOpenDialog() {
  const ref = createRef<NewBranchDialogRef>();
  const setIsDirty = vi.fn<(dirty: boolean) => void>();
  const setBankTree = vi.fn<SetTree>();
  const setReportTree = vi.fn<SetTree>();
  act(() =>
    root.render(
      <NewBranchDialog
        ref={ref}
        setIsDirty={setIsDirty}
        setBankTree={setBankTree}
        setReportTree={setReportTree}
      />,
    ),
  );
  act(() => ref.current!.addBranch('report'));
  const input = document.querySelector<HTMLInputElement>('#new-branch-name');
  if (!input) throw new Error('dialog did not open');
  return { input, setIsDirty, setBankTree, setReportTree };
}

function typeInto(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function submitWithEnter(input: HTMLInputElement): void {
  act(() => {
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
    // Implicit submission: what the browser does when Enter is pressed in a form's text field.
    input.form!.requestSubmit();
  });
}

describe('NewBranchDialog', () => {
  it('puts the input inside a form whose submit button is Create', () => {
    const { input } = renderOpenDialog();
    expect(input.form).not.toBeNull();
    const submit = input.form!.querySelector<HTMLButtonElement>('button[type="submit"]');
    expect(submit?.textContent).toBe('Create');
    const cancel = [...input.form!.querySelectorAll('button')].find(
      b => b.textContent === 'Cancel',
    );
    expect(cancel?.type).toBe('button');
  });

  it('creates the branch and closes when the form is submitted with Enter', () => {
    const { input, setIsDirty, setReportTree, setBankTree } = renderOpenDialog();
    typeInto(input, 'ביטוחים');
    submitWithEnter(input);

    expect(setReportTree).toHaveBeenCalledTimes(1);
    expect(setBankTree).not.toHaveBeenCalled();
    const updater = setReportTree.mock.calls[0][0] as (
      prev: FlatNode<CustomData>[],
    ) => FlatNode<CustomData>[];
    expect(updater([])).toEqual([
      expect.objectContaining({ parent: 'report', text: 'ביטוחים', droppable: true }),
    ]);
    expect(setIsDirty).toHaveBeenCalledWith(true);
    expect(document.querySelector('#new-branch-name')).toBeNull();
  });

  it('does nothing on Enter while the name is blank', () => {
    const { input, setReportTree } = renderOpenDialog();
    typeInto(input, '   ');
    submitWithEnter(input);

    expect(setReportTree).not.toHaveBeenCalled();
    expect(document.querySelector('#new-branch-name')).not.toBeNull();
  });

  it('closes without creating anything on Escape', () => {
    const { input, setReportTree, setIsDirty } = renderOpenDialog();
    typeInto(input, 'ביטוחים');
    act(() => {
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
    });

    expect(setReportTree).not.toHaveBeenCalled();
    expect(setIsDirty).not.toHaveBeenCalled();
    expect(document.querySelector('#new-branch-name')).toBeNull();
  });
});
