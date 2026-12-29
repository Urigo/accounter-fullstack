import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ROUTES } from '../../router/routes.js';
import { signOut } from '../sign-out.js';

const { endThisSession, toastError } = vi.hoisted(() => ({
  endThisSession: vi.fn<() => Promise<void>>(),
  toastError: vi.fn<(title: string, options?: unknown) => void>(),
}));

vi.mock('../auth-api.js', () => ({ endThisSession }));
vi.mock('sonner', () => ({ toast: { error: toastError } }));

const NOTE_KEY = 'accounter:session';
const assign = vi.fn<(address: string) => void>();

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem(NOTE_KEY, '{"email":"dana@example.com"}');
  vi.spyOn(window.location, 'assign').mockImplementation(address => assign(String(address)));
});

afterEach(() => {
  vi.restoreAllMocks();
});

it('ends the session at the server, then forgets the person and loads the sign-in screen', async () => {
  endThisSession.mockResolvedValue(undefined);

  await signOut();

  expect(endThisSession).toHaveBeenCalledOnce();
  expect(localStorage.getItem(NOTE_KEY)).toBeNull();
  expect(assign).toHaveBeenCalledExactlyOnceWith(ROUTES.LOGIN);
});

it('says that the person is still signed in when the server could not be reached', async () => {
  endThisSession.mockRejectedValue(new Error('offline'));

  await signOut();

  expect(toastError).toHaveBeenCalledWith('You are still signed in', expect.anything());
  expect(localStorage.getItem(NOTE_KEY)).not.toBeNull();
  expect(assign).not.toHaveBeenCalled();
});
