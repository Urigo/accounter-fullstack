import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DiscussionKind } from '../../../../gql/graphql.js';
import type { StartDiscussionInput } from '../../../../gql/schema-types.js';
import { DiscussionComposer } from '../discussion-composer.js';
import type { DiscussionItemOption } from '../discussion-items.js';
import { BUSINESS_ID, CHARGE_ID } from './discussion-fixtures.js';
import { chooseOption, submit, writeText } from './discussion-helpers.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ITEMS: DiscussionItemOption[] = [
  { key: 'charge', label: 'The charge', item: { chargeId: CHARGE_ID } },
  {
    key: 'document:doc-1',
    label: 'Tax Invoice 1042 · 2026-03-01',
    item: { documentId: 'doc-1' },
  },
  {
    key: 'transaction:tx-1',
    label: 'Transaction · 2026-03-03 · -1,000.00 ₪ · Bank transfer',
    item: { transactionId: 'tx-1' },
  },
];

let container: HTMLDivElement;
let root: Root;
let onStart: ReturnType<typeof vi.fn<(input: StartDiscussionInput) => Promise<boolean>>>;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  onStart = vi.fn<(input: StartDiscussionInput) => Promise<boolean>>(async () => true);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const renderComposer = (
  items: DiscussionItemOption[] = ITEMS,
  preferredItemKey: string | null = null,
): HTMLFormElement => {
  act(() =>
    root.render(
      <DiscussionComposer
        businessId={BUSINESS_ID}
        items={items}
        preferredItemKey={preferredItemKey}
        onStart={onStart}
      />,
    ),
  );
  return container.querySelector<HTMLFormElement>('[data-discussion-composer]')!;
};

const kindButton = (kind: DiscussionKind): HTMLButtonElement =>
  container.querySelector<HTMLButtonElement>(`[data-composer-kind="${kind}"]`)!;

const itemSelect = (): HTMLSelectElement =>
  container.querySelector<HTMLSelectElement>('[data-composer-item]')!;

describe('DiscussionComposer: the item a counter opened it on', () => {
  it('starts on that item, then leaves the picker free', () => {
    renderComposer(ITEMS, 'transaction:tx-1');
    expect(itemSelect().value).toBe('transaction:tx-1');

    chooseOption(itemSelect(), 'document:doc-1');
    // The same item again is not a change: the choice is kept.
    renderComposer(ITEMS, 'transaction:tx-1');
    expect(itemSelect().value).toBe('document:doc-1');
  });

  it('moves to another item when another counter is pressed', () => {
    renderComposer(ITEMS, 'document:doc-1');
    renderComposer(ITEMS, 'transaction:tx-1');
    expect(itemSelect().value).toBe('transaction:tx-1');
  });

  it('sends the discussion on that item', async () => {
    const form = renderComposer(ITEMS, 'document:doc-1');
    writeText(form, 'Which job is this for?');
    await submit(form);
    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({ item: { documentId: 'doc-1' } }),
    );
  });
});

describe('DiscussionComposer', () => {
  it('lists the charge first, then its documents and transactions, by their labels', () => {
    renderComposer();
    expect([...itemSelect().options].map(option => option.textContent)).toEqual(
      ITEMS.map(option => option.label),
    );
    expect(itemSelect().value).toBe('charge');
  });

  it('starts a note on the charge by default, with the text trimmed', async () => {
    const form = renderComposer();
    writeText(form, '  Paid in two instalments.  ');
    await submit(form);

    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledWith({
      item: { chargeId: CHARGE_ID },
      kind: DiscussionKind.Note,
      content: 'Paid in two instalments.',
    });
  });

  it('sends the document picked, and an issue when the kind is switched', async () => {
    const form = renderComposer();
    chooseOption(itemSelect(), 'document:doc-1');
    act(() => kindButton(DiscussionKind.Issue).click());
    expect(kindButton(DiscussionKind.Issue).getAttribute('aria-pressed')).toBe('true');
    expect(kindButton(DiscussionKind.Note).getAttribute('aria-pressed')).toBe('false');

    writeText(form, 'Is this the right invoice?');
    await submit(form);

    expect(onStart).toHaveBeenCalledWith({
      item: { documentId: 'doc-1' },
      kind: DiscussionKind.Issue,
      content: 'Is this the right invoice?',
    });
  });

  it('sends the transaction picked', async () => {
    const form = renderComposer();
    chooseOption(itemSelect(), 'transaction:tx-1');
    writeText(form, 'Fee waived by the bank.');
    await submit(form);

    expect(onStart).toHaveBeenCalledWith({
      item: { transactionId: 'tx-1' },
      kind: DiscussionKind.Note,
      content: 'Fee waived by the bank.',
    });
  });

  it('names the action by the kind', () => {
    renderComposer();
    const submitButton = (): string | null | undefined =>
      container.querySelector('button[type="submit"]')?.textContent;
    expect(submitButton()).toBe('Add note');
    act(() => kindButton(DiscussionKind.Issue).click());
    expect(submitButton()).toBe('Open issue');
  });

  it('refuses an empty text, and a text of blanks, with an error and no request', async () => {
    const form = renderComposer();
    await submit(form);
    expect(form.querySelector('[role="alert"]')?.textContent).toBe('Write a message first.');

    writeText(form, '   \n  ');
    expect(form.querySelector('[role="alert"]')).toBeNull();
    await submit(form);
    expect(form.querySelector('[role="alert"]')?.textContent).toBe('Write a message first.');

    expect(onStart).not.toHaveBeenCalled();
  });

  it('takes the error away once the writer types', async () => {
    const form = renderComposer();
    await submit(form);
    expect(form.querySelector('[role="alert"]')).not.toBeNull();
    writeText(form, 'Something');
    expect(form.querySelector('[role="alert"]')).toBeNull();
  });

  it('refuses a text over 10,000 characters, and accepts exactly 10,000', async () => {
    const form = renderComposer();
    writeText(form, 'a'.repeat(10_001));
    await submit(form);
    expect(form.querySelector('[role="alert"]')?.textContent).toBe(
      'The message is too long: at most 10,000 characters.',
    );
    expect(onStart).not.toHaveBeenCalled();

    writeText(form, ` ${'a'.repeat(10_000)} `);
    await submit(form);
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it('clears the text once the discussion is started, and keeps it when it was not', async () => {
    const form = renderComposer();
    const text = (): string => form.querySelector('textarea')!.value;

    onStart.mockResolvedValueOnce(false);
    writeText(form, 'Keep me');
    await submit(form);
    expect(text()).toBe('Keep me');

    await submit(form);
    expect(onStart).toHaveBeenCalledTimes(2);
    expect(text()).toBe('');
  });

  it('falls back to the charge when the picked item left the list', async () => {
    const form = renderComposer();
    chooseOption(itemSelect(), 'document:doc-1');
    act(() => root.render(<DiscussionComposer businessId={BUSINESS_ID} items={[ITEMS[0]!]} onStart={onStart} />));

    writeText(form, 'Still here');
    await submit(form);
    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({ item: { chargeId: CHARGE_ID } }),
    );
  });
});
