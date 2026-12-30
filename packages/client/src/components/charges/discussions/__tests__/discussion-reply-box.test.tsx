import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReplyToDiscussionInput } from '../../../../gql/schema-types.js';
import { DiscussionReplyBox } from '../discussion-reply-box.js';
import { BUSINESS_ID } from './discussion-fixtures.js';
import { submit, writeText } from './discussion-helpers.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let onReply: ReturnType<typeof vi.fn<(input: ReplyToDiscussionInput) => Promise<boolean>>>;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  onReply = vi.fn<(input: ReplyToDiscussionInput) => Promise<boolean>>(async () => true);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const renderBox = (discussionId = 'discussion-1'): HTMLFormElement => {
  act(() =>
    root.render(
      <DiscussionReplyBox businessId={BUSINESS_ID} discussionId={discussionId} onReply={onReply} />,
    ),
  );
  return container.querySelector<HTMLFormElement>('[data-discussion-reply]')!;
};

describe('DiscussionReplyBox', () => {
  it('sends its discussion id and the text, trimmed', async () => {
    const form = renderBox('discussion-7');
    writeText(form, ' Yes, that is the one. ');
    await submit(form);

    expect(onReply).toHaveBeenCalledTimes(1);
    expect(onReply).toHaveBeenCalledWith({
      discussionId: 'discussion-7',
      content: 'Yes, that is the one.',
    });
  });

  it('clears the box once the reply is added', async () => {
    const form = renderBox();
    writeText(form, 'Done');
    await submit(form);
    expect(form.querySelector('textarea')!.value).toBe('');
  });

  it('keeps the text when the reply was not added, so it can be sent again', async () => {
    onReply.mockResolvedValueOnce(false);
    const form = renderBox();
    writeText(form, 'Try again');
    await submit(form);
    expect(form.querySelector('textarea')!.value).toBe('Try again');
  });

  it('refuses an empty reply with an error and no request', async () => {
    const form = renderBox();
    writeText(form, '  ');
    await submit(form);

    expect(form.querySelector('[role="alert"]')?.textContent).toBe('Write a message first.');
    expect(onReply).not.toHaveBeenCalled();
  });

  it('refuses a reply over 10,000 characters', async () => {
    const form = renderBox();
    writeText(form, 'b'.repeat(10_001));
    await submit(form);

    expect(form.querySelector('[role="alert"]')?.textContent).toContain('too long');
    expect(onReply).not.toHaveBeenCalled();
  });

  it('sends on Cmd or Ctrl and Enter', async () => {
    const form = renderBox();
    writeText(form, 'Shortcut');
    await act(async () => {
      form
        .querySelector('textarea')!
        .dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }),
        );
    });
    expect(onReply).toHaveBeenCalledWith({ discussionId: 'discussion-1', content: 'Shortcut' });
  });
});
