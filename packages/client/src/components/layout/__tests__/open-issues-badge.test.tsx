import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { getRequest, type GraphQLTaggedNode } from 'relay-runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { notifyDiscussionsChanged } from '../../charges/discussions/discussion-changes.js';
import { OpenIssuesBadge, OpenIssuesBadgeView } from '../open-issues-badge.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { useQueryMock, refetchMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn<(query: unknown, variables: unknown, options: unknown) => unknown>(),
  refetchMock: vi.fn<() => Promise<void>>(),
}));

vi.mock('../../../relay/section-query.js', () => ({ useSectionQuery: useQueryMock }));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  useQueryMock.mockReset();
  refetchMock.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = (element: React.ReactElement): void =>
  act(() => root.render(<MemoryRouter>{element}</MemoryRouter>));

const answer = (data: unknown): void => {
  useQueryMock.mockReturnValue([{ data, fetching: false }, refetchMock]);
};

const badge = (): HTMLAnchorElement | null =>
  container.querySelector<HTMLAnchorElement>('[data-slot="open-issues-badge"]');

describe('OpenIssuesBadgeView', () => {
  it('shows how many issues are open, linking to the Discussions page', () => {
    render(<OpenIssuesBadgeView count={3} />);

    expect(badge()!.textContent).toBe('3open');
    expect(badge()!.getAttribute('href')).toBe('/charges/discussions');
    expect(badge()!.getAttribute('aria-label')).toBe('3 open issues');
  });

  it('says "issue" for one', () => {
    render(<OpenIssuesBadgeView count={1} />);

    expect(badge()!.getAttribute('aria-label')).toBe('1 open issue');
  });

  it('is hidden at zero', () => {
    render(<OpenIssuesBadgeView count={0} />);

    expect(badge()).toBeNull();
    expect(container.textContent).toBe('');
  });
});

describe('OpenIssuesBadge', () => {
  it('reads the count of open issues, without an error toast when it cannot', () => {
    answer({ discussionCounts: { openIssues: 4 } });
    render(<OpenIssuesBadge />);

    const [query, , options] = useQueryMock.mock.calls[0]!;
    expect(getRequest(query as GraphQLTaggedNode).params.name).toBe('UseOpenIssuesCountQuery');
    expect(options).toMatchObject({ quiet: true });
    expect(badge()!.textContent).toContain('4');
  });

  it('shows nothing until the count arrives, and when it cannot be read', () => {
    answer(undefined);
    render(<OpenIssuesBadge />);

    expect(badge()).toBeNull();
  });

  it('reads the count again whenever a discussion changed, and not after it unmounted', () => {
    answer({ discussionCounts: { openIssues: 2 } });
    render(<OpenIssuesBadge />);
    expect(refetchMock).not.toHaveBeenCalled();

    act(() => notifyDiscussionsChanged());
    expect(refetchMock).toHaveBeenCalledTimes(1);

    act(() => root.render(<div />));
    act(() => notifyDiscussionsChanged());
    expect(refetchMock).toHaveBeenCalledTimes(1);
  });
});
