import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HeaderTasks } from '../../../hooks/use-header-tasks.js';
import { ROUTES } from '../../../router/routes.js';
import { ReceiptsToIssueBadge, ReceiptsToIssueBadgeView } from '../receipts-to-issue-badge.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { useHeaderTasks } = vi.hoisted(() => ({
  useHeaderTasks: vi.fn<() => HeaderTasks | undefined>(),
}));
vi.mock('../../../hooks/use-header-tasks.js', () => ({ useHeaderTasks }));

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

const render = (element: React.ReactElement): void =>
  act(() => root.render(<MemoryRouter>{element}</MemoryRouter>));

const badge = (): HTMLAnchorElement | null =>
  container.querySelector<HTMLAnchorElement>('[data-slot="receipts-to-issue-badge"]');

describe('ReceiptsToIssueBadgeView', () => {
  it('shows how many payments wait for a receipt, opening the oldest one', () => {
    render(<ReceiptsToIssueBadgeView count={3} />);

    expect(badge()!.textContent).toBe('3to issue');
    expect(badge()!.getAttribute('href')).toBe('/documents/receipts-to-issue?open=next');
    expect(badge()!.getAttribute('aria-label')).toBe('3 payments waiting for a receipt');
  });

  it('says "payment" for one', () => {
    render(<ReceiptsToIssueBadgeView count={1} />);

    expect(badge()!.getAttribute('aria-label')).toBe('1 payment waiting for a receipt');
  });

  it('is hidden at zero', () => {
    render(<ReceiptsToIssueBadgeView count={0} />);

    expect(badge()).toBeNull();
    expect(container.textContent).toBe('');
  });
});

describe('ReceiptsToIssueBadge', () => {
  it('shows nothing until the count arrives', () => {
    useHeaderTasks.mockReturnValue(undefined);
    render(<ReceiptsToIssueBadge />);
    expect(badge()).toBeNull();

    useHeaderTasks.mockReturnValue({
      receipts: 4,
      clientDocuments: { outstanding: 0, due: 0 },
      contracts: [],
    });
    render(<ReceiptsToIssueBadge />);
    expect(badge()!.textContent).toContain('4');
  });
});

describe('the Receipts to Issue page', () => {
  it('has an address, which can ask to open the oldest preview', () => {
    expect(ROUTES.DOCUMENTS.RECEIPTS_TO_ISSUE()).toBe('/documents/receipts-to-issue');
    expect(ROUTES.DOCUMENTS.RECEIPTS_TO_ISSUE(true)).toBe('/documents/receipts-to-issue?open=next');
  });
});
