import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApprovalWatcher } from '../misc-table.js';

// `useFragment` hands back the plain fixture it is given (see `src/relay/testing.ts`).
vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Approval = { id: string; accountantApproval: string };

describe('other charges: approval watcher', () => {
  let container: HTMLDivElement;
  let root: Root;
  const onChange = vi.fn();

  beforeEach(() => {
    container = document.createElement('div');
    root = createRoot(container);
    onChange.mockReset();
  });

  afterEach(() => act(() => root.unmount()));

  const render = (charges: Approval[]): void =>
    act(() => {
      root.render(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- `useFragment` is mocked to the identity
        <ApprovalWatcher charges={charges as any} onChange={onChange} />,
      );
    });

  it('re-reads when a listed charge changes its approval', () => {
    render([
      { id: 'a', accountantApproval: 'UNAPPROVED' },
      { id: 'b', accountantApproval: 'PENDING' },
    ]);
    expect(onChange).not.toHaveBeenCalled();

    render([
      { id: 'a', accountantApproval: 'APPROVED' },
      { id: 'b', accountantApproval: 'PENDING' },
    ]);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('does not re-read when charges only join or leave the list', () => {
    render([{ id: 'a', accountantApproval: 'UNAPPROVED' }]);
    render([
      { id: 'a', accountantApproval: 'UNAPPROVED' },
      { id: 'c', accountantApproval: 'APPROVED' },
    ]);
    render([{ id: 'c', accountantApproval: 'APPROVED' }]);
    expect(onChange).not.toHaveBeenCalled();
  });
});
