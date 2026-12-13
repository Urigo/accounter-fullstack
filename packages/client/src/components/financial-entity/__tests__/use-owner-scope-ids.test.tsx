import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserContext, type UserInfo } from '../../../providers/user-provider.js';
import { useOwnerScopeIds } from '../use-owner-scope-ids.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let result: string[] | undefined;

function Probe(): null {
  result = useOwnerScopeIds();
  return null;
}

const userWithScope = (activeReadScope: string[]): UserInfo =>
  ({
    username: 'user',
    context: { adminBusinessId: activeReadScope[0] ?? '', activeReadScope },
  }) as unknown as UserInfo;

describe('useOwnerScopeIds', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    result = ['not rendered'];
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (user: UserInfo | null): void =>
    act(() =>
      root.render(
        <UserContext.Provider value={{ userContext: user, setUserContext: vi.fn() }}>
          <Probe />
        </UserContext.Provider>,
      ),
    );

  it('is every business of the read scope, not just the first', () => {
    render(userWithScope(['business-a', 'business-b']));

    expect(result).toEqual(['business-a', 'business-b']);
  });

  it('is undefined for an empty read scope', () => {
    render(userWithScope([]));

    expect(result).toBeUndefined();
  });

  it('is undefined before the user context is there', () => {
    render(null);

    expect(result).toBeUndefined();
  });
});
