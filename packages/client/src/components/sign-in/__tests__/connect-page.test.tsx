import { act } from 'react';
import { Route, Routes, useLocation } from 'react-router';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthApiError, type ConnectionRequest } from '../../../lib/auth-api.js';
import { ROUTES } from '../../../router/routes.js';
import { clickOn, control } from '../../../test-utils/forms.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';

const { api, session } = vi.hoisted(() => {
  vi.stubEnv('VITE_AUTH_SESSIONS', '1');
  return {
    api: { fetchConnectionRequest: vi.fn(), allowConnection: vi.fn(), denyConnection: vi.fn() },
    session: { opensSignedIn: true, onSignedInElsewhere: vi.fn() },
  };
});

vi.mock('../../../lib/auth-api.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  ...api,
}));
vi.mock('../../../lib/cookie-session.js', () => session);

import { ConnectPage } from '../connect-page.js';

const REQUEST: ConnectionRequest = {
  app: {
    name: 'Totally Your Bank',
    address: 'assistant.example',
    page: 'https://assistant.example/people/mallory/callback',
  },
  access: 'READ_WRITE',
  account: { id: 'account-1', email: 'dana@example.com' },
  businesses: ['Example Ltd.', 'Another Ltd.'],
};

const assign = vi.fn<(address: string) => void>();

beforeEach(() => {
  vi.clearAllMocks();
  session.opensSignedIn = true;
  session.onSignedInElsewhere.mockReturnValue(() => {});
  api.fetchConnectionRequest.mockResolvedValue(REQUEST);
  api.allowConnection.mockResolvedValue('https://assistant.example/callback?code=1');
  api.denyConnection.mockResolvedValue('https://assistant.example/callback?error=access_denied');
  vi.spyOn(window.location, 'assign').mockImplementation(address => assign(String(address)));
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(() => {
  vi.unstubAllEnvs();
});

function Elsewhere() {
  const { pathname, search, state } = useLocation();
  return <output>{pathname + search + JSON.stringify(state)}</output>;
}

async function open(): Promise<HTMLDivElement> {
  const { container } = renderWithRouter(
    <Routes>
      <Route path={ROUTES.CONNECT()} element={<ConnectPage />} />
      <Route path="*" element={<Elsewhere />} />
    </Routes>,
    { initialEntries: [ROUTES.CONNECT('request-1')] },
  );
  await act(async () => {});
  return container;
}

/** What stands beside a name on the page, such as "Your account". */
const fact = (container: HTMLElement, term: string): string | undefined =>
  [...container.querySelectorAll('dt')].find(element => element.textContent === term)
    ?.nextElementSibling?.textContent;

describe('the question', () => {
  it('leads with where the answer goes, since an app can call itself anything', async () => {
    const container = await open();

    expect(container.querySelector('h1')?.textContent).toBe(
      'assistant.example wants to work in your books',
    );
    expect(fact(container, 'It calls itself')).toBe('Totally Your Bank');
    // Whose page it is on a website that has pages of many people.
    expect(fact(container, 'Full address')).toBe(
      'https://assistant.example/people/mallory/callback',
    );
    expect(fact(container, 'Your account')).toContain('dana@example.com');
    expect(fact(container, 'Businesses')).toBe('Example Ltd.Another Ltd.');
    expect(api.fetchConnectionRequest).toHaveBeenCalledWith('request-1');
  });

  it('says when the app is a program on this computer', async () => {
    api.fetchConnectionRequest.mockResolvedValue({
      ...REQUEST,
      app: { name: null, address: null, page: null },
    });
    const container = await open();

    expect(container.querySelector('h1')?.textContent).toBe(
      'A program on your computer wants to work in your books',
    );
    expect(fact(container, 'It calls itself')).toBeUndefined();
    expect(fact(container, 'Full address')).toBeUndefined();
  });

  it('is asked anew when somebody else signs in in another tab', async () => {
    const container = await open();
    const [onSignedIn] = session.onSignedInElsewhere.mock.calls[0];
    api.fetchConnectionRequest.mockResolvedValue({
      ...REQUEST,
      account: { id: 'account-2', email: 'noa@example.com' },
      businesses: ['Third Ltd.'],
    });

    await act(async () => onSignedIn({ email: 'noa@example.com' }));

    expect(fact(container, 'Your account')).toContain('noa@example.com');
    expect(container.textContent).not.toContain('Example Ltd.');
    await clickOn(container, 'Allow');
    expect(api.allowConnection).toHaveBeenCalledExactlyOnceWith('request-1', {
      access: 'READ_WRITE',
      accountId: 'account-2',
    });
  });

  it('lets the person sign in to another account first', async () => {
    const container = await open();

    await clickOn(container, 'Use another one');

    expect(container.textContent).toContain('/login?reauth=1&returnTo=%2Fconnect%2Frequest-1');
  });
});

describe('the answer', () => {
  it('allows what the app asked for, and goes back to it', async () => {
    const container = await open();

    await clickOn(container, 'Allow');

    expect(api.allowConnection).toHaveBeenCalledExactlyOnceWith('request-1', {
      access: 'READ_WRITE',
      accountId: 'account-1',
    });
    expect(assign).toHaveBeenCalledExactlyOnceWith('https://assistant.example/callback?code=1');
    // A program on this computer may leave the page standing.
    expect(container.textContent).toContain('Go back to the app. This tab can be closed.');
  });

  it('allows only reading when the person chooses that', async () => {
    const container = await open();
    const onlyRead = [...container.querySelectorAll('label')].find(
      label => label.textContent === 'Only read',
    )!;

    await act(async () => onlyRead.querySelector('input')!.click());
    await clickOn(container, 'Allow');

    expect(api.allowConnection).toHaveBeenCalledExactlyOnceWith('request-1', {
      access: 'READ',
      accountId: 'account-1',
    });
  });

  it('cannot allow more than the app asked for', async () => {
    api.fetchConnectionRequest.mockResolvedValue({ ...REQUEST, access: 'READ' });
    const container = await open();

    expect(fact(container, 'What it may do')).toBe('Only read');
    expect(container.querySelector('input')).toBeNull();
    await clickOn(container, 'Allow');
    expect(api.allowConnection).toHaveBeenCalledExactlyOnceWith(
      'request-1',
      expect.objectContaining({ access: 'READ' }),
    );
  });

  it('refuses, and tells the app so', async () => {
    const container = await open();

    await clickOn(container, 'Do not allow');

    expect(api.denyConnection).toHaveBeenCalledExactlyOnceWith('request-1');
    expect(api.allowConnection).not.toHaveBeenCalled();
    expect(assign).toHaveBeenCalledExactlyOnceWith(
      'https://assistant.example/callback?error=access_denied',
    );
  });

  it('stands, also when somebody signs in in another tab afterwards', async () => {
    const container = await open();
    const [onSignedIn] = session.onSignedInElsewhere.mock.calls[0];
    await clickOn(container, 'Allow');
    api.fetchConnectionRequest.mockRejectedValue(new AuthApiError('LINK_EXPIRED'));

    await act(async () => onSignedIn({ email: 'dana@example.com' }));

    expect(container.querySelector('h1')?.textContent).toBe('Connected');
  });

  it('stays, with the reason, when the server did not take it', async () => {
    api.allowConnection.mockRejectedValue(new AuthApiError('UNREACHABLE'));
    const container = await open();

    await clickOn(container, 'Allow');

    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      'The server could not be reached.',
    );
    expect(control(container, 'Allow')).toHaveProperty('disabled', false);
  });
});

it('has nothing to allow for somebody without a workspace, and says how to get one', async () => {
  api.fetchConnectionRequest.mockResolvedValue({ ...REQUEST, businesses: [] });
  const container = await open();

  expect(control(container, 'Allow')).toBeNull();
  expect(control(container, 'See how to get one')?.getAttribute('href')).toBe(ROUTES.WELCOME);

  await clickOn(container, 'Go back to the app');
  expect(api.denyConnection).toHaveBeenCalledOnce();
});

describe('a request that cannot be answered here', () => {
  it('has nobody sign in first, and comes back', async () => {
    session.opensSignedIn = false;
    const container = await open();

    expect(container.textContent).toBe('/login{"returnTo":"/connect/request-1"}');
    expect(api.fetchConnectionRequest).not.toHaveBeenCalled();
  });

  it.each(['UNAUTHENTICATED', 'REAUTH_REQUIRED'])(
    'has somebody who is refused with %s sign in again, and comes back',
    async code => {
      const signInAgain = '/login?reauth=1&returnTo=%2Fconnect%2Frequest-1';
      api.fetchConnectionRequest.mockRejectedValueOnce(new AuthApiError(code));
      expect((await open()).textContent).toContain(signInAgain);

      // They thought about it for long.
      api.allowConnection.mockRejectedValue(new AuthApiError(code));
      const container = await open();
      await clickOn(container, 'Allow');
      expect(container.textContent).toContain(signInAgain);
    },
  );

  it('is over when it waited too long', async () => {
    api.allowConnection.mockRejectedValue(new AuthApiError('LINK_EXPIRED'));
    const container = await open();

    await clickOn(container, 'Allow');

    expect(container.querySelector('h1')?.textContent).toBe('This request is over');
    expect(container.querySelector('button')).toBeNull();
  });

  it('can be asked for again when the server was not ready', async () => {
    api.fetchConnectionRequest.mockRejectedValueOnce(new AuthApiError('RATE_LIMITED'));
    const container = await open();
    expect(container.textContent).toContain('Too many attempts.');

    await clickOn(container, 'Try again');

    expect(control(container, 'Allow')).not.toBeNull();
  });
});
