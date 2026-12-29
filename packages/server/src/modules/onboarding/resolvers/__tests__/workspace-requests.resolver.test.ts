import { GraphQLError } from 'graphql';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminWorkspaceRequestsProvider } from '../../providers/admin-workspace-requests.provider.js';
import { WorkspaceRequestsProvider } from '../../providers/workspace-requests.provider.js';
import { workspaceRequestsResolvers } from '../workspace-requests.resolver.js';

type AnyResolver = (parent: unknown, args: unknown, context: unknown, info: unknown) => unknown;

const REQUEST = { id: '00000000-0000-0000-0000-00000000aa01', status: 'PENDING' };

function injectorWith(providers: [unknown, unknown][]) {
  const map = new Map(providers);
  return {
    get: (token: unknown) => {
      if (!map.has(token)) {
        throw new Error(`Unexpected provider requested: ${String(token)}`);
      }
      return map.get(token);
    },
  };
}

const call = (resolver: unknown, args: unknown, injector: unknown) =>
  (resolver as AnyResolver)({}, args, { injector }, {});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('workspace request resolvers', () => {
  it('requestWorkspace goes to the provider that knows only the caller, with the input alone', async () => {
    const requestWorkspace = vi.fn(async () => REQUEST);
    const injector = injectorWith([[WorkspaceRequestsProvider, { requestWorkspace }]]);
    const input = { companyName: 'Example Ltd.', companyNumber: '515555555', banks: 'Hapoalim' };

    expect(
      await call(workspaceRequestsResolvers.Mutation!.requestWorkspace, { input }, injector),
    ).toBe(REQUEST);
    expect(requestWorkspace).toHaveBeenCalledWith(input);
  });

  it('adminWorkspaceRequests and declineWorkspaceRequest go to the super-admin provider', async () => {
    const listOpenRequests = vi.fn(async () => [REQUEST]);
    const declineRequest = vi.fn(async () => ({ ...REQUEST, status: 'DECLINED' }));
    const injector = injectorWith([
      [AdminWorkspaceRequestsProvider, { listOpenRequests, declineRequest }],
    ]);

    expect(
      await call(workspaceRequestsResolvers.Query!.adminWorkspaceRequests, {}, injector),
    ).toEqual([REQUEST]);
    expect(
      await call(
        workspaceRequestsResolvers.Mutation!.declineWorkspaceRequest,
        { id: REQUEST.id, reason: 'Not yet' },
        injector,
      ),
    ).toMatchObject({ status: 'DECLINED' });
    expect(declineRequest).toHaveBeenCalledWith(REQUEST.id, 'Not yet');
  });

  it('passes a refusal of the super-admin provider on to the caller', async () => {
    const forbidden = new GraphQLError('Super-admin access required', {
      extensions: { code: 'FORBIDDEN' },
    });
    const injector = injectorWith([
      [
        AdminWorkspaceRequestsProvider,
        {
          listOpenRequests: vi.fn(async () => {
            throw forbidden;
          }),
        },
      ],
    ]);

    await expect(
      call(workspaceRequestsResolvers.Query!.adminWorkspaceRequests, {}, injector),
    ).rejects.toBe(forbidden);
  });

  it("Viewer.workspaceRequest is the caller's own latest request", async () => {
    const getOwnLatestRequest = vi.fn(async () => REQUEST);
    const injector = injectorWith([[WorkspaceRequestsProvider, { getOwnLatestRequest }]]);

    expect(await call(workspaceRequestsResolvers.Viewer!.workspaceRequest, {}, injector)).toBe(
      REQUEST,
    );
    expect(getOwnLatestRequest).toHaveBeenCalledWith();
  });

  it('Viewer.workspaceRequest is null, not an error, when the request cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const injector = injectorWith([
      [
        WorkspaceRequestsProvider,
        {
          getOwnLatestRequest: vi.fn(async () => {
            throw new Error('connection refused');
          }),
        },
      ],
    ]);

    expect(
      await call(workspaceRequestsResolvers.Viewer!.workspaceRequest, {}, injector),
    ).toBeNull();
  });
});
