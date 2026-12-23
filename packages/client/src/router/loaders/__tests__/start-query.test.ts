import { beforeEach, describe, expect, it, vi } from 'vitest';
import { startQuery, startQueryForUser } from '../start-query.js';

const { canSendMock, readContextMock, rememberedMock } = vi.hoisted(() => ({
  canSendMock: vi.fn<() => Promise<boolean>>(),
  readContextMock: vi.fn<() => Promise<unknown>>(),
  rememberedMock: vi.fn<() => unknown>(),
}));

vi.mock('../../../providers/urql.js', () => ({ canSendAuthenticatedRequests: canSendMock }));
vi.mock('../root-loader.js', () => ({
  readLoaderUserContext: readContextMock,
  rememberedUserContext: rememberedMock,
}));

const REMEMBERED = { adminBusinessId: 'owner-remembered' };
const FRESH = { adminBusinessId: 'owner-fresh' };

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const never = () => new Promise<never>(() => undefined);

beforeEach(() => {
  canSendMock.mockReset().mockResolvedValue(true);
  readContextMock.mockReset().mockResolvedValue(FRESH);
  rememberedMock.mockReset().mockReturnValue(null);
});

describe('startQuery', () => {
  it('returns at once, and starts the query when the code is in', async () => {
    const start = vi.fn();
    const code = Promise.withResolvers<string>();

    expect(startQuery(code.promise, start)).toBeNull();
    await settle();
    // The session is checked while the code downloads, not after it.
    expect(canSendMock).toHaveBeenCalledOnce();
    expect(start).not.toHaveBeenCalled();

    code.resolve('code');
    await settle();
    expect(start).toHaveBeenCalledExactlyOnceWith('code');
  });

  it('starts nothing without a session', async () => {
    canSendMock.mockResolvedValue(false);
    const start = vi.fn();
    startQuery(Promise.resolve('code'), start);
    await settle();

    expect(start).not.toHaveBeenCalled();
  });

  it('never reads the user context', async () => {
    startQuery(Promise.resolve('code'), vi.fn());
    await settle();

    expect(rememberedMock).not.toHaveBeenCalled();
    expect(readContextMock).not.toHaveBeenCalled();
  });
});

describe('startQueryForUser', () => {
  it('uses the remembered user context, without waiting for a new one', async () => {
    rememberedMock.mockReturnValue(REMEMBERED);
    readContextMock.mockImplementation(never);
    const start = vi.fn();

    expect(startQueryForUser(Promise.resolve('code'), start)).toBeNull();
    await settle();

    expect(start).toHaveBeenCalledExactlyOnceWith('code', REMEMBERED);
    expect(readContextMock).not.toHaveBeenCalled();
  });

  it('starts nothing from a remembered context without a session', async () => {
    rememberedMock.mockReturnValue(REMEMBERED);
    canSendMock.mockResolvedValue(false);
    const start = vi.fn();
    startQueryForUser(Promise.resolve('code'), start);
    await settle();

    expect(start).not.toHaveBeenCalled();
  });

  it('waits for the user context on a first visit', async () => {
    const start = vi.fn();
    startQueryForUser(Promise.resolve('code'), start);
    await settle();

    expect(start).toHaveBeenCalledExactlyOnceWith('code', FRESH);
  });

  it('starts nothing when there is no user context', async () => {
    readContextMock.mockResolvedValue(null);
    const start = vi.fn();
    startQueryForUser(Promise.resolve('code'), start);
    await settle();

    expect(start).not.toHaveBeenCalled();
  });
});

// A failure nobody handles is reported by the test run as an error, so these fail if one escapes.
describe.each([
  ['startQuery', startQuery],
  ['startQueryForUser', startQueryForUser],
])('%s drops a failure', (_name, run) => {
  it('of the code', async () => {
    const start = vi.fn();
    expect(run(Promise.reject(new Error('chunk')), start)).toBeNull();
    await settle();
    expect(start).not.toHaveBeenCalled();
  });

  it('of the session check, thrown or rejected', async () => {
    rememberedMock.mockReturnValue(REMEMBERED);
    const start = vi.fn();
    canSendMock.mockRejectedValueOnce(new Error('session'));
    expect(run(Promise.resolve('code'), start)).toBeNull();
    canSendMock.mockImplementationOnce(() => {
      throw new Error('session');
    });
    expect(run(Promise.resolve('code'), start)).toBeNull();
    await settle();
    expect(start).not.toHaveBeenCalled();
  });

  it('of the query, thrown or rejected', async () => {
    run(Promise.resolve('code'), () => {
      throw new Error('query');
    });
    run(Promise.resolve('code'), () => Promise.reject(new Error('query')));
    await settle();
    expect(canSendMock.mock.calls.length + readContextMock.mock.calls.length).toBe(2);
  });
});
