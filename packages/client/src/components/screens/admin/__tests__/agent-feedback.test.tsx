import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentFeedbackKind, AgentFeedbackStatus } from '../../../../gql/graphql.js';
import type { AgentFeedbackItem } from '../../../../hooks/use-agent-feedback.js';
import { UserContext, type UserInfo } from '../../../../providers/user-context.js';
import { AgentFeedbackScreen } from '../agent-feedback.js';

const { feedbackState, refreshMock, sessionViewerState, setStatusMock, useAgentFeedbackMock } =
  vi.hoisted(() => {
    const state = {
      fetching: false,
      error: undefined as { message: string } | undefined,
      feedback: [] as AgentFeedbackItem[],
    };
    const refresh = vi.fn();
    return {
      feedbackState: state,
      refreshMock: refresh,
      sessionViewerState: {
        fetching: false,
        viewer: { isSuperAdmin: true } as { isSuperAdmin: boolean } | null,
      },
      setStatusMock: vi.fn(
        async (feedback: { id: string; businessId: string; status: AgentFeedbackStatus }) => ({
          id: feedback.id,
          status: feedback.status,
        }),
      ),
      useAgentFeedbackMock: vi.fn((_options: { status: unknown; pause?: boolean }) => ({
        ...state,
        refresh,
      })),
    };
  });

vi.mock('../../../../hooks/use-agent-feedback.js', () => ({
  AGENT_FEEDBACK_LIMIT: 200,
  useAgentFeedback: useAgentFeedbackMock,
}));

vi.mock('../../../../hooks/use-set-agent-feedback-status.js', () => ({
  useSetAgentFeedbackStatus: () => ({ fetching: false, setAgentFeedbackStatus: setStatusMock }),
}));

vi.mock('../../../../hooks/use-viewer.js', () => ({
  useSessionViewer: () => ({
    fetching: sessionViewerState.fetching,
    error: undefined,
    viewer: sessionViewerState.viewer,
  }),
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const GUILD_ID = '00000000-0000-0000-0000-0000000000a1';
const LTD_ID = '00000000-0000-0000-0000-0000000000a2';

function item(overrides: Partial<AgentFeedbackItem>): AgentFeedbackItem {
  return {
    id: '00000000-0000-0000-0000-000000000f01',
    businessId: GUILD_ID,
    kind: AgentFeedbackKind.Confusing,
    summary: 'Say which date allCharges filters by',
    details: null,
    subject: 'Query.allCharges',
    agentName: 'claude',
    status: AgentFeedbackStatus.New,
    createdAt: '2026-12-10T09:30:00.000Z' as unknown as Date,
    ...overrides,
  };
}

const NEW_NOTE = item({});
const MISSING = item({
  id: '00000000-0000-0000-0000-000000000f02',
  businessId: LTD_ID,
  kind: AgentFeedbackKind.MissingCapability,
  summary: 'No way to list charges by VAT period',
  details: 'x'.repeat(400),
  subject: null,
});
const DONE_NOTE = item({
  id: '00000000-0000-0000-0000-000000000f03',
  kind: AgentFeedbackKind.Bug,
  summary: 'Ledger regeneration returned an empty error',
  status: AgentFeedbackStatus.Done,
});

function userContextWith(memberships: { businessId: string; businessName: string }[]): UserInfo {
  return {
    username: 'uri',
    context: {
      memberships: memberships.map(membership => ({ ...membership, role: 'business_owner' })),
      activeReadScope: [GUILD_ID],
      adminBusinessId: GUILD_ID,
      defaultLocalCurrency: 'ILS',
      defaultCryptoConversionFiatCurrency: 'USD',
      financialAccountsBusinessesIds: [],
      foreignSecuritiesBusinessId: null,
      locality: 'Israel',
    },
  };
}

const TWO_BUSINESSES = userContextWith([
  { businessId: GUILD_ID, businessName: 'Guild' },
  { businessId: LTD_ID, businessName: 'Uri Ltd' },
]);

describe('AgentFeedbackScreen', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    feedbackState.fetching = false;
    feedbackState.error = undefined;
    feedbackState.feedback = [NEW_NOTE, MISSING, DONE_NOTE];
    sessionViewerState.fetching = false;
    sessionViewerState.viewer = { isSuperAdmin: true };
    refreshMock.mockClear();
    setStatusMock.mockClear();
    useAgentFeedbackMock.mockClear();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  async function render(userInfo: UserInfo = TWO_BUSINESSES): Promise<void> {
    await act(async () => {
      root.render(
        <UserContext.Provider value={{ userContext: userInfo, setUserContext: () => {} }}>
          <MemoryRouter>
            <AgentFeedbackScreen />
          </MemoryRouter>
        </UserContext.Provider>,
      );
    });
  }

  const rows = () => [...container.querySelectorAll('[data-testid="agent-feedback-row"]')];
  const button = (label: string, scope: ParentNode = container) =>
    [...scope.querySelectorAll('button')].find(element => element.textContent?.includes(label));

  async function selectTab(label: string): Promise<void> {
    const tab = [...container.querySelectorAll('[role="tab"]')].find(element =>
      element.textContent?.startsWith(label),
    );
    await act(async () => {
      tab?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    });
  }

  it('refuses anyone but a super-admin, without reading the feedback', async () => {
    sessionViewerState.viewer = { isSuperAdmin: false };
    await render();

    expect(container.textContent).toContain('Super-admin access required');
    expect(rows()).toHaveLength(0);
    expect(useAgentFeedbackMock).toHaveBeenLastCalledWith({ status: null, pause: true });
  });

  it('opens on the new notes, with a count on each tab', async () => {
    await render();

    expect(rows().map(row => row.textContent)).toEqual([
      expect.stringContaining('Say which date allCharges filters by'),
      expect.stringContaining('No way to list charges by VAT period'),
    ]);
    const tabs = [...container.querySelectorAll('[role="tab"]')].map(tab => tab.textContent);
    expect(tabs).toEqual(['New2', 'Acknowledged0', 'Done1', 'Dismissed0', 'All3']);
  });

  it('lists the other states on their tabs', async () => {
    await render();
    await selectTab('Done');
    expect(rows().map(row => row.textContent)).toEqual([
      expect.stringContaining('Ledger regeneration returned an empty error'),
    ]);

    await selectTab('All');
    expect(rows()).toHaveLength(3);
  });

  it('names the business of each note when the viewer has more than one', async () => {
    await render();
    expect(rows()[0]!.textContent).toContain('for Guild');
    expect(rows()[1]!.textContent).toContain('for Uri Ltd');
  });

  it('leaves the business out for a viewer of one', async () => {
    await render(userContextWith([{ businessId: GUILD_ID, businessName: 'Guild' }]));
    expect(rows()[0]!.textContent).not.toContain('for Guild');
  });

  it("sets a note's status in its own business, then reads the list again", async () => {
    await render();
    await act(async () => {
      button('Acknowledge', rows()[1]!)?.click();
    });

    expect(setStatusMock).toHaveBeenCalledWith({
      id: MISSING.id,
      businessId: LTD_ID,
      status: AgentFeedbackStatus.Acknowledged,
    });
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it('does not read the list again when the change failed', async () => {
    setStatusMock.mockResolvedValueOnce(undefined as never);
    await render();
    await act(async () => {
      button('Dismiss', rows()[0]!)?.click();
    });

    expect(setStatusMock).toHaveBeenCalledTimes(1);
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it('offers to reopen a closed note', async () => {
    await render();
    await selectTab('Done');
    await act(async () => {
      button('Reopen', rows()[0]!)?.click();
    });

    expect(setStatusMock).toHaveBeenCalledWith({
      id: DONE_NOTE.id,
      businessId: GUILD_ID,
      status: AgentFeedbackStatus.New,
    });
  });

  it('folds long details until asked', async () => {
    await render();
    const row = rows()[1]!;
    expect(row.textContent).not.toContain('x'.repeat(400));

    await act(async () => {
      button('Show more', row)?.click();
    });
    expect(row.textContent).toContain('x'.repeat(400));
  });

  it('searches the summary, details, subject and agent', async () => {
    await render();
    const input = container.querySelector<HTMLInputElement>('input[aria-label="Search feedback"]')!;
    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setValue.call(input, 'allcharges');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });

    expect(rows()).toHaveLength(1);
    expect(rows()[0]!.textContent).toContain('Say which date allCharges filters by');
  });

  it('says when no agent has sent anything', async () => {
    feedbackState.feedback = [];
    await render();
    expect(container.textContent).toContain('No agent has sent feedback yet.');
  });

  it('shows why the list could not be read', async () => {
    feedbackState.feedback = [];
    feedbackState.error = { message: 'Forbidden' };
    await render();
    expect(container.textContent).toContain('Could not load agent feedback');
    expect(container.textContent).toContain('Forbidden');
  });
});
