import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROUTES } from '../../../router/routes.js';
import { MobileSidebar } from '../mobile-sidebar.js';
import { Sidebar } from '../sidebar.js';
import {
  agentFeedbackSidelink,
  newFeedbackLabel,
  sidelinks,
  sidelinksFor,
  superAdminSidelink,
} from '../sidelinks.js';

const { sessionViewerState, feedbackCountState, useNewAgentFeedbackCountMock } = vi.hoisted(() => {
  const countState = { count: null as number | null };
  return {
    sessionViewerState: {
      viewer: null as { isSuperAdmin: boolean } | null,
    },
    feedbackCountState: countState,
    useNewAgentFeedbackCountMock: vi.fn((_options?: { pause?: boolean }) => countState.count),
  };
});

vi.mock('../../../hooks/use-agent-feedback.js', () => ({
  AGENT_FEEDBACK_LIMIT: 200,
  useNewAgentFeedbackCount: useNewAgentFeedbackCountMock,
}));

// The page has loaded: the sidebar's own reads are not held back (use-after-page-load.test.tsx).
vi.mock('../../../hooks/use-after-page-load.js', () => ({ useAfterPageLoad: () => true }));

vi.mock('../../../hooks/use-viewer.js', () => ({
  useSessionViewer: () => ({
    fetching: false,
    error: undefined,
    viewer: sessionViewerState.viewer,
  }),
}));

// It queries the server when opened; the sidebars only have to mount it.
vi.mock('../../common/modals/uniform-format-files-modal.js', () => ({
  UniformFormatFilesDownloadModal: () => null,
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const VIEWERS = [
  ['a super-admin', { isSuperAdmin: true }, true],
  ['a member who is not a super-admin', { isSuperAdmin: false }, false],
  ['a session that has not loaded', null, false],
] as const;

describe('sidelinksFor', () => {
  it.each(VIEWERS)('for %s', (_label, viewer, shown) => {
    const links = sidelinksFor(viewer);
    expect(links.includes(superAdminSidelink)).toBe(shown);
    expect(links.includes(agentFeedbackSidelink)).toBe(shown);
    expect(links.slice(0, sidelinks.length)).toEqual(sidelinks);
  });

  it('never adds the link to the shared static list', () => {
    sidelinksFor({ isSuperAdmin: true });
    expect(sidelinks).not.toContain(superAdminSidelink);
    expect(sidelinks).not.toContain(agentFeedbackSidelink);
  });

  it('labels the feedback link with the count of new notes, leaving the shared link as it is', () => {
    const feedbackLink = sidelinksFor({ isSuperAdmin: true }, '3').at(-1);
    expect(feedbackLink).toMatchObject({ href: ROUTES.ADMIN.AGENT_FEEDBACK, label: '3' });
    expect(agentFeedbackSidelink.label).toBe('');
  });
});

describe('newFeedbackLabel', () => {
  it.each([
    [null, ''],
    [0, ''],
    [3, '3'],
    [199, '199'],
    [200, '200+'],
  ])('%s new notes read %j', (count, label) => {
    expect(newFeedbackLabel(count, 200)).toBe(label);
  });
});

describe('Super Admin link in the sidebars', () => {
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
  });

  const adminLink = () => document.body.querySelector(`a[href="${ROUTES.ADMIN.DASHBOARD}"]`);
  const feedbackLink = () =>
    document.body.querySelector(`a[href="${ROUTES.ADMIN.AGENT_FEEDBACK}"]`);

  it.each(VIEWERS)('desktop sidebar, %s', async (_label, viewer, shown) => {
    sessionViewerState.viewer = viewer;
    await act(async () => {
      root.render(
        <MemoryRouter>
          <Sidebar />
        </MemoryRouter>,
      );
    });

    expect(adminLink() !== null).toBe(shown);
    expect(feedbackLink() !== null).toBe(shown);
    // The count is read only for a super-admin.
    expect(useNewAgentFeedbackCountMock).toHaveBeenLastCalledWith({ pause: !shown });
  });

  it('shows the count of new feedback on the desktop link', async () => {
    sessionViewerState.viewer = { isSuperAdmin: true };
    feedbackCountState.count = 4;
    try {
      await act(async () => {
        root.render(
          <MemoryRouter>
            <Sidebar />
          </MemoryRouter>,
        );
      });

      expect(feedbackLink()?.textContent).toContain('4');
    } finally {
      feedbackCountState.count = null;
    }
  });

  it.each(VIEWERS)('mobile sidebar, %s', async (_label, viewer, shown) => {
    sessionViewerState.viewer = viewer;
    await act(async () => {
      root.render(
        <MemoryRouter>
          <MobileSidebar />
        </MemoryRouter>,
      );
    });
    // The links are in a sheet that opens from the menu icon.
    await act(async () => {
      container.querySelector('svg')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(document.body.textContent).toContain('Charges');
    expect(adminLink() !== null).toBe(shown);
  });
});
