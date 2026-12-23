import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ProviderKey } from '../../gql/graphql.js';
import { UserContext, type UserInfo } from '../../providers/user-provider.js';
import { usePaysThroughDeel } from '../use-pays-through-deel.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Context = { fetchOptions: { headers: Record<string, string> } };

/** The providers each business has connected, by business id */
let connected: Record<string, ProviderKey[]> = {};
const asked: string[] = [];

const { client } = vi.hoisted(() => ({
  client: { query: vi.fn<(document: unknown, variables: unknown, context: unknown) => unknown>() },
}));

vi.mock('urql', async importOriginal => ({
  ...(await importOriginal<typeof import('urql')>()),
  useClient: () => client,
}));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  asked.length = 0;
  client.query.mockImplementation((_document, _variables, context) => {
    const businessId = (context as Context).fetchOptions.headers['x-business-scope'];
    asked.push(businessId);
    const providerCredentials = (connected[businessId] ?? []).map(provider => ({ provider }));
    return { toPromise: () => Promise.resolve({ data: { providerCredentials } }) };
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
