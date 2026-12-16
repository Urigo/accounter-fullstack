import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithRouter } from '@/test-utils/render-with-router.js';
import { DiscussionCounter, discussionCounterText } from '../discussion-counter.js';

const counter = (container: HTMLElement): HTMLButtonElement | null =>
  container.querySelector<HTMLButtonElement>('[data-discussion-counter]');

describe('DiscussionCounter: its three looks (V1 to V3)', () => {
  it('with open issues is filled, and shows how many are open', () => {
    const { container } = renderWithRouter(<DiscussionCounter summary={{ total: 5, open: 2 }} />);
    const button = counter(container)!;
    expect(button.dataset.discussionCounter).toBe('open');
    expect(button.textContent).toBe('2');
    expect(button.className).toContain('bg-amber-600');
    expect(button.getAttribute('aria-label')).toBe(
      'Discussions: 2 open issues, 5 discussions in all',
    );
  });

  it('says "issue", not "issues", for one, and leaves out the total when all are open', () => {
    const { container } = renderWithRouter(<DiscussionCounter summary={{ total: 1, open: 1 }} />);
    expect(counter(container)!.getAttribute('aria-label')).toBe('Discussions: 1 open issue');
  });

  it('with only notes and resolved issues is outlined, with no number', () => {
    const { container } = renderWithRouter(<DiscussionCounter summary={{ total: 3, open: 0 }} />);
    const button = counter(container)!;
    expect(button.dataset.discussionCounter).toBe('quiet');
    expect(button.textContent).toBe('');
    expect(button.className).toContain('bg-transparent');
    expect(button.className).not.toContain('bg-amber-600');
    expect(button.getAttribute('aria-label')).toBe('Discussions: 3 discussions, none open');
  });

  it('with no discussions shows nothing', () => {
    const { container } = renderWithRouter(<DiscussionCounter summary={{ total: 0, open: 0 }} />);
    expect(counter(container)).toBeNull();
    expect(container.querySelector('button')).toBeNull();
  });

  it('shows nothing until the counts arrive', () => {
    const { container } = renderWithRouter(<DiscussionCounter summary={undefined} />);
    expect(container.querySelector('button')).toBeNull();
  });

  it('opens what it counts when pressed, without toggling the row around it', () => {
    const onOpen = vi.fn<() => void>();
    const onRowClick = vi.fn<() => void>();
    const { container } = renderWithRouter(
      // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- stands in for the table row
      <div onClick={onRowClick}>
        <DiscussionCounter summary={{ total: 1, open: 1 }} onOpen={onOpen} />
      </div>,
    );
    act(() => counter(container)!.click());
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it('only explains itself, with no way to open, when it is not given one', () => {
    const onRowClick = vi.fn<() => void>();
    const { container } = renderWithRouter(
      // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- stands in for the table row
      <div onClick={onRowClick}>
        <DiscussionCounter summary={{ total: 1, open: 0 }} />
      </div>,
    );
    act(() => counter(container)!.click());
    expect(onRowClick).not.toHaveBeenCalled();
  });
});

describe('discussionCounterText', () => {
  it('names a single quiet discussion in the singular', () => {
    expect(discussionCounterText({ total: 1, open: 0 })).toBe('1 discussion, none open');
  });
});
