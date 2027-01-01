import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authErrorCode } from '../auth-api.js';
import { keptReturnTo } from '../return-to.js';
import { enter, leaveForGoogle, openAppOnReload } from '../sign-in.js';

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
const replace = vi.fn<(address: string) => void>();

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  noteArriving.mockReturnValue(true);
  vi.spyOn(window.location, 'assign').mockImplementation(address => assign(String(address)));
  vi.spyOn(window.location, 'replace').mockImplementation(address => replace(String(address)));
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('opening a page as the person who has just signed in', () => {
  it('loads it anew, where they were going, in place of the page they signed in on', () => {
    enter('/reports/vat?year=2026');

    expect(noteArriving).toHaveBeenCalledOnce();
    expect(replace).toHaveBeenCalledExactlyOnceWith('/reports/vat?year=2026');
    expect(assign).not.toHaveBeenCalled();
  });

  it('never leaves the app, whatever the answer named', () => {
    enter('https://elsewhere.example/');

    expect(replace).toHaveBeenCalledExactlyOnceWith('/charges');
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
    expect(replace).not.toHaveBeenCalled();
  });

  it('opens the app when a page that still shows something is loaded again', () => {
    const ofTheRouter = { key: 'abc' };
    window.history.replaceState(ofTheRouter, '', '/login#second-step');

    openAppOnReload();

    expect(noteArriving).toHaveBeenCalledOnce();
    expect(window.location.pathname + window.location.hash).toBe('/');
    expect(window.history.state).toEqual(ofTheRouter);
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
