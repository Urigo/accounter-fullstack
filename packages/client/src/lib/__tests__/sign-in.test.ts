import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authErrorCode } from '../auth-api.js';
import { keptReturnTo } from '../return-to.js';
import { enter, leaveForGoogle } from '../sign-in.js';

const { startGoogle, noteArriving } = vi.hoisted(() => ({
  startGoogle: vi.fn<(purpose: { returnTo: string }) => Promise<string>>(),
  noteArriving: vi.fn<() => boolean>(),
}));

vi.mock('../auth-api.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  startGoogle,
}));
vi.mock('../cookie-session.js', () => ({ noteArriving }));

const assign = vi.fn<(address: string) => void>();

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  noteArriving.mockReturnValue(true);
  vi.spyOn(window.location, 'assign').mockImplementation(address => assign(String(address)));
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('opening a page as the person who has just signed in', () => {
  it('loads it anew, where they were going', () => {
    enter('/reports/vat?year=2026');

    expect(noteArriving).toHaveBeenCalledOnce();
    expect(assign).toHaveBeenCalledExactlyOnceWith('/reports/vat?year=2026');
  });

  it('never leaves the app, whatever the answer named', () => {
    enter('https://elsewhere.example/');

    expect(assign).toHaveBeenCalledExactlyOnceWith('/charges');
  });

  it('stays, with the reason, in a browser that will not keep the session', () => {
    noteArriving.mockReturnValue(false);

    let error: unknown;
    try {
      enter('/charges');
    } catch (reason) {
      error = reason;
    }

    expect(authErrorCode(error)).toBe('SESSION_NOT_KEPT');
    expect(assign).not.toHaveBeenCalled();
  });
});

describe('leaving for Google', () => {
  it('keeps the address to go back to, which a refusal of Google does not carry', async () => {
    startGoogle.mockResolvedValue('https://accounts.example/auth');

    await leaveForGoogle('/reports/vat');

    expect(startGoogle).toHaveBeenCalledWith({ returnTo: '/reports/vat' });
    expect(keptReturnTo()).toBe('/reports/vat');
    expect(noteArriving).toHaveBeenCalledOnce();
    expect(assign).toHaveBeenCalledExactlyOnceWith('https://accounts.example/auth');
  });

  it('leaves nothing behind when it cannot start', async () => {
    startGoogle.mockRejectedValue(new Error('no'));

    await expect(leaveForGoogle('/reports/vat')).rejects.toThrow('no');

    expect(keptReturnTo()).toBeNull();
    expect(noteArriving).not.toHaveBeenCalled();
  });
});
