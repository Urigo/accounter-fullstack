import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ProviderKey } from '../../gql/schema-types.js';
import { UserContext, type UserInfo } from '../../providers/user-context.js';
import { usePaysThroughDeel } from '../use-pays-through-deel.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The providers each business has connected, by business id */
let connected: Record<string, ProviderKey[]> = {};
const asked: string[] = [];

const { fetchMock } = vi.hoisted(() => ({
  fetchMock:
    vi.fn<(query: unknown, variables: unknown, businessId: string) => Promise<unknown>>(),
}));

vi.mock('../../relay/fetch-of-business.js', () => ({ fetchOfBusiness: fetchMock }));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  asked.length = 0;
  fetchMock.mockImplementation(async (_query, _variables, businessId) => {
    asked.push(businessId);
    const providerCredentials = (connected[businessId] ?? []).map(provider => ({ provider }));
    return { providerCredentials };
  });
  container = document.createElement('div');
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
});

function Probe({ enabled }: { enabled: boolean }) {
  return <>{String(usePaysThroughDeel(enabled))}</>;
}

async function render(roles: Record<string, string>, activeReadScope: string[], enabled = true) {
  const userContext = {
    username: 'user',
    context: {
      memberships: Object.entries(roles).map(([businessId, role]) => ({ businessId, role })),
      activeReadScope,
    },
  } as unknown as UserInfo;
  await act(async () => {
    root.render(
      <UserContext.Provider value={{ userContext, setUserContext: () => {} }}>
        <Probe enabled={enabled} />
      </UserContext.Provider>,
    );
  });
  return container.textContent;
}

it('finds Deel in any owned business of the scope, not only the first', async () => {
  connected = { b: [ProviderKey.GreenInvoice, ProviderKey.Deel] };
  const roles = { a: 'business_owner', b: 'business_owner', c: 'business_owner' };

  expect(await render(roles, ['a', 'b', 'c'])).toBe('true');
  expect(asked).toEqual(['a', 'b']);
});

it('is false once the business with Deel is out of the scope', async () => {
  connected = { b: [ProviderKey.Deel] };
  const roles = { a: 'business_owner', b: 'business_owner' };

  expect(await render(roles, ['a', 'b'])).toBe('true');
  expect(await render(roles, ['a'])).toBe('false');
});

it('does not ask about a business the user does not own', async () => {
  connected = { a: [ProviderKey.Deel] };

  expect(await render({ a: 'accountant' }, ['a'])).toBe('false');
  expect(asked).toEqual([]);
});

it('asks nothing until it is enabled', async () => {
  connected = { a: [ProviderKey.Deel] };

  expect(await render({ a: 'business_owner' }, ['a'], false)).toBe('false');
  expect(asked).toEqual([]);
  expect(await render({ a: 'business_owner' }, ['a'])).toBe('true');
});

it('goes on to the next business when one cannot answer', async () => {
  connected = { b: [ProviderKey.Deel] };
  fetchMock.mockRejectedValueOnce(new Error('Not allowed'));
  const roles = { a: 'business_owner', b: 'business_owner' };

  expect(await render(roles, ['a', 'b'])).toBe('true');
});
