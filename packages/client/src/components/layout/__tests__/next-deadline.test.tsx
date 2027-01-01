import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DocumentsToIssue } from '../../../hooks/use-documents-to-issue.js';
import { NextDeadline } from '../next-deadline.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { usePaysThroughDeel, useDocumentsToIssue } = vi.hoisted(() => ({
  useDocumentsToIssue: vi.fn<() => DocumentsToIssue | undefined>(),
  usePaysThroughDeel: vi.fn((enabled: boolean) => enabled),
}));
vi.mock('../../../hooks/use-pays-through-deel.js', () => ({ usePaysThroughDeel }));
vi.mock('../../../hooks/use-documents-to-issue.js', () => ({ useDocumentsToIssue }));
const toIssue = (outstanding: number): DocumentsToIssue => ({
  receipts: 0,
  clientDocuments: { outstanding, due: 5 },
});

let container: HTMLDivElement;
let root: Root;

const render = () =>
  act(() =>
    root.render(
      <MemoryRouter>
        <NextDeadline />
      </MemoryRouter>,
    ),
  );

beforeEach(() => {
  useDocumentsToIssue.mockReturnValue(undefined);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  render();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const button = () => container.querySelector('button')!;

it('does not ask about Deel when the page loads', () => {
  expect(usePaysThroughDeel).toHaveBeenLastCalledWith(false);
});

it('asks once the button is pointed at', () => {
  act(() => {
    button().dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
  });
  expect(usePaysThroughDeel).toHaveBeenLastCalledWith(true);
});

it('lists Deel salaries when opened from the keyboard', () => {
  act(() => button().focus());
  act(() => {
    button().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  expect(document.body.textContent).toContain('Deel salaries for');
});

it('names the documents to issue once it is known that some are, and drops them when none is', () => {
  expect(button().textContent).not.toContain('Client documents');
  useDocumentsToIssue.mockReturnValue(toIssue(3));
  render();
  expect(button().textContent).toContain('Client documents due');
  useDocumentsToIssue.mockReturnValue(toIssue(0));
  render();
  expect(button().textContent).not.toContain('Client documents');
});
