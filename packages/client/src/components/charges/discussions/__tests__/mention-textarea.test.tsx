import { act, useState, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DiscussionReplyBox } from '../discussion-reply-box.js';
import type { MockedQueryOptions } from '../../../../relay/testing.js';
import { MentionTextarea } from '../mention-textarea.js';
import { BUSINESS_ID } from './discussion-fixtures.js';
import { pressKey, submit, writeTextWithCaret } from './discussion-helpers.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;


const { useQueryMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn<(options: MockedQueryOptions) => unknown>(),
}));

vi.mock('../../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../../relay/testing.js')).mockedSectionQuery(useQueryMock),
}));

const DANA = { userId: '0193a1b2-0000-7000-8000-000000000001', name: 'Dana Example' };
const NOAM = { userId: '0193a1b2-0000-7000-8000-000000000002', name: 'Noam Sample' };

const answer = (state: { data?: unknown; fetching?: boolean; error?: unknown }): void => {
  useQueryMock.mockReturnValue([{ fetching: false, ...state }, vi.fn()]);
};
const withMembers = (): void => answer({ data: { discussionMembers: [DANA, NOAM] } });

const onKeyDown = vi.fn<(key: string) => void>();

/** A controlled box, as the draft form uses it. */
function Box({ initial = '' }: { initial?: string }): ReactElement {
  const [value, setValue] = useState(initial);
  return (
    <MentionTextarea
      aria-label="Message"
      businessId={BUSINESS_ID}
      value={value}
      onValueChange={setValue}
      onKeyDown={event => onKeyDown(event.key)}
    />
  );
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  useQueryMock.mockReset();
  onKeyDown.mockReset();
  withMembers();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const renderBox = (): HTMLTextAreaElement => {
  act(() => root.render(<Box />));
  return container.querySelector('textarea')!;
};

// The list is in a portal, so it is looked for in the whole document.
const picker = (): HTMLElement | null => document.body.querySelector('[data-mention-picker]');
const options = (): HTMLElement[] => [
  ...document.body.querySelectorAll<HTMLElement>('[data-mention-option]'),
];
const optionNames = (): string[] => options().map(option => option.textContent ?? '');
const highlighted = (): string | undefined =>
  options().find(option => option.getAttribute('data-selected') === 'true')?.textContent ?? undefined;

describe('MentionTextarea: opening', () => {
  it('opens a list of the business’s members when @ is typed, and asks for that business', () => {
    const textarea = renderBox();
    expect(picker()).toBeNull();

    writeTextWithCaret(textarea, '@');

    expect(optionNames()).toEqual(['Dana Example', 'Noam Sample']);
    expect(useQueryMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ variables: { businessId: BUSINESS_ID } }),
    );
  });

  it('fetches nothing until a mention is typed', () => {
    const textarea = renderBox();
    writeTextWithCaret(textarea, 'Just a message, no mention');
    expect(useQueryMock).not.toHaveBeenCalled();
    expect(picker()).toBeNull();
  });

  it('opens at the start of a word in the middle of the text', () => {
    const textarea = renderBox();
    writeTextWithCaret(textarea, 'Can you check @ before Friday?', 15);
    expect(optionNames()).toHaveLength(2);
  });

  it('does not open inside an email address', () => {
    const textarea = renderBox();
    writeTextWithCaret(textarea, 'Send it to accounts@example.com');
    expect(picker()).toBeNull();
    expect(useQueryMock).not.toHaveBeenCalled();
  });

  it('does not open when the caret is not in the mention', () => {
    const textarea = renderBox();
    writeTextWithCaret(textarea, '@da and then more text', 22);
    expect(picker()).toBeNull();
  });

  it('says so while the members are loading, and when they cannot be loaded', () => {
    answer({ fetching: true });
    const textarea = renderBox();
    writeTextWithCaret(textarea, '@');
    expect(document.body.querySelector('[data-mention-status]')?.textContent).toBe(
      'Loading people…',
    );

    answer({ error: new Error('network') });
    writeTextWithCaret(textarea, '@d');
    expect(document.body.querySelector('[role="alert"]')?.textContent).toBe(
      'Could not load the people to mention.',
    );
  });
});

describe('MentionTextarea: filtering', () => {
  it('narrows the list to the names that hold what was typed after the @', () => {
    const textarea = renderBox();
    writeTextWithCaret(textarea, '@');
    writeTextWithCaret(textarea, '@sam');
    expect(optionNames()).toEqual(['Noam Sample']);

    writeTextWithCaret(textarea, '@DANA E');
    expect(optionNames()).toEqual(['Dana Example']);
  });

  it('closes when no one matches, and Enter then does what it always does', () => {
    const textarea = renderBox();
    writeTextWithCaret(textarea, '@zzz');
    expect(picker()).toBeNull();

    expect(pressKey(textarea, 'Enter')).toBe(true);
    expect(onKeyDown).toHaveBeenCalledWith('Enter');

    writeTextWithCaret(textarea, '@');
    expect(optionNames()).toHaveLength(2);
  });
});

describe('MentionTextarea: picking', () => {
  it('writes the token in place of the @ and what followed it, and closes', () => {
    const textarea = renderBox();
    writeTextWithCaret(textarea, 'Please ask @no');

    act(() => options()[0]!.click());

    expect(textarea.value).toBe(`Please ask @[Noam Sample](user:${NOAM.userId}) `);
    expect(textarea.selectionStart).toBe(textarea.value.length);
    expect(picker()).toBeNull();
  });

  it('writes it at the caret and keeps the text after it', () => {
    const textarea = renderBox();
    writeTextWithCaret(textarea, 'Ask @da about the invoice', 7);

    act(() => options()[0]!.click());

    const token = `@[Dana Example](user:${DANA.userId})`;
    expect(textarea.value).toBe(`Ask ${token} about the invoice`);
    expect(textarea.selectionStart).toBe(`Ask ${token} `.length);
  });

  it('picks the highlighted member with Enter, and the others with the arrow keys', () => {
    const textarea = renderBox();
    writeTextWithCaret(textarea, '@');
    expect(highlighted()).toBe('Dana Example');

    expect(pressKey(textarea, 'ArrowDown')).toBe(false);
    expect(highlighted()).toBe('Noam Sample');
    pressKey(textarea, 'ArrowDown');
    expect(highlighted()).toBe('Dana Example');
    pressKey(textarea, 'ArrowUp');
    expect(highlighted()).toBe('Noam Sample');

    expect(pressKey(textarea, 'Enter')).toBe(false);
    expect(textarea.value).toBe(`@[Noam Sample](user:${NOAM.userId}) `);
    expect(onKeyDown).not.toHaveBeenCalled();
  });

  it('exposes the open list and its highlighted option to assistive technology', () => {
    const textarea = renderBox();
    expect(textarea.getAttribute('aria-expanded')).toBe('false');

    writeTextWithCaret(textarea, '@');
    expect(textarea.getAttribute('aria-expanded')).toBe('true');
    const list = document.body.querySelector(`[id="${textarea.getAttribute('aria-controls')}"]`);
    expect(list).not.toBeNull();
    expect(options()[0]!.id).toBe(textarea.getAttribute('aria-activedescendant'));

    pressKey(textarea, 'ArrowDown');
    expect(options()[1]!.id).toBe(textarea.getAttribute('aria-activedescendant'));

    pressKey(textarea, 'Escape');
    expect(textarea.getAttribute('aria-expanded')).toBe('false');
    expect(textarea.hasAttribute('aria-activedescendant')).toBe(false);
  });
});

describe('MentionTextarea: Escape', () => {
  it('closes the list without changing the text, and it stays closed while typing on', () => {
    const textarea = renderBox();
    writeTextWithCaret(textarea, '@da');
    expect(picker()).not.toBeNull();

    pressKey(textarea, 'Escape');
    expect(picker()).toBeNull();
    expect(textarea.value).toBe('@da');

    writeTextWithCaret(textarea, '@dan');
    expect(picker()).toBeNull();
  });

  it('opens again for another @', () => {
    const textarea = renderBox();
    writeTextWithCaret(textarea, '@da');
    pressKey(textarea, 'Escape');

    writeTextWithCaret(textarea, '@da and @');
    expect(optionNames()).toHaveLength(2);
  });

  it('opens again when the @ is deleted and typed anew', () => {
    const textarea = renderBox();
    writeTextWithCaret(textarea, '@da');
    pressKey(textarea, 'Escape');

    writeTextWithCaret(textarea, '');
    writeTextWithCaret(textarea, '@');
    expect(optionNames()).toHaveLength(2);
  });

  it('is left to the box when no list is open', () => {
    const textarea = renderBox();
    writeTextWithCaret(textarea, 'No mention');
    pressKey(textarea, 'Escape');
    expect(onKeyDown).toHaveBeenCalledWith('Escape');
  });
});

describe('DiscussionReplyBox with a mention', () => {
  it('sends the token with the text', async () => {
    const onReply = vi.fn(async () => true);
    act(() =>
      root.render(
        <DiscussionReplyBox businessId={BUSINESS_ID} discussionId="discussion-1" onReply={onReply} />,
      ),
    );
    const form = container.querySelector<HTMLFormElement>('[data-discussion-reply]')!;
    const textarea = form.querySelector('textarea')!;

    writeTextWithCaret(textarea, 'Thanks @sa');
    act(() => options()[0]!.click());
    await submit(form);

    expect(onReply).toHaveBeenCalledWith({
      discussionId: 'discussion-1',
      content: `Thanks @[Noam Sample](user:${NOAM.userId})`,
    });
  });
});
