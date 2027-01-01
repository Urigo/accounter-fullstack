import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetMutationDedupe } from '../../../../helpers/mutation-dedupe.js';
import { AuthApiError } from '../../../../lib/auth-api.js';
import { UserContext } from '../../../../providers/user-context.js';
import {
  createTestEnvironment,
  type TestPayload,
} from '../../../../relay/testing-environment.js';
import { ROUTES } from '../../../../router/routes.js';
import { clickOn, control, fillIn } from '../../../../test-utils/forms.js';
import { renderWithRouter } from '../../../../test-utils/render-with-router.js';
import { WelcomeAccountPage } from '../../welcome-account.js';
import { AccountScreen } from '../index.js';

/** The account page over Relay's store, against a server that keeps one account. */

const { current, api, passkeys, toast } = vi.hoisted(() => ({
  current: {
    environment: null as unknown,
    secondStepDue: null as string | null,
    status: 'ACTIVE',
  },
  api: {
    fetchSignInMethods: vi.fn(),
    sendSignInLink: vi.fn(),
    startGoogle: vi.fn(),
    startAuthenticatorApp: vi.fn(),
    addAuthenticatorApp: vi.fn(),
  },
  passkeys: {
    supportsPasskeys: vi.fn<() => boolean>(),
    loadPasskeys: vi.fn(async () => ({})),
    addPasskey: vi.fn(),
  },
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    loading: vi.fn(),
    dismiss: vi.fn(),
  },
}));

vi.mock('../../../../relay/environment.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  getRelayEnvironment: () => current.environment,
  useCurrentRelayEnvironment: () => current.environment,
}));
vi.mock('../../../../lib/auth-api.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  ...api,
}));
vi.mock('../../../../lib/passkeys.js', () => passkeys);
vi.mock('../../../../hooks/use-viewer.js', () => ({
  useSessionViewer: () => ({
    viewer: {
      email: 'dana@example.com',
      secondStepDue: current.secondStepDue,
      status: current.status,
    },
    fetching: false,
  }),
}));
vi.mock('sonner', () => ({ toast }));

const LAPTOP = {
  id: 'method-1',
  kind: 'PASSKEY',
  label: 'Work laptop',
  addedAt: '2026-01-02T10:00:00.000Z',
  lastUsedAt: null,
};
const EMAIL = {
  id: 'method-2',
  kind: 'EMAIL',
  label: 'dana@example.com',
  addedAt: '2026-01-01T10:00:00.000Z',
  lastUsedAt: '2026-01-03T10:00:00.000Z',
};
const HERE = {
  id: 'session-1',
  browser: 'Chrome',
  system: 'macOS',
  ipAddress: '192.0.2.1',
  signedInAt: '2026-01-03T10:00:00.000Z',
  lastSeenAt: '2026-01-03T11:00:00.000Z',
  isCurrent: true,
};
const PHONE = { ...HERE, id: 'session-2', browser: 'Safari', system: 'iOS', isCurrent: false };
const TOKEN = {
  id: 'token-1',
  name: 'Monthly export',
  hint: 'wxyz',
  access: 'READ',
  businessIds: ['business-2'],
  expiresAt: '2099-01-01T00:00:00.000Z',
  lastUsedAt: null,
};
const APP = {
  id: 'app-1',
  name: 'Totally Your Bank',
  address: 'assistant.example',
  access: 'READ_WRITE',
  connectedAt: '2026-01-02T10:00:00.000Z',
  lastUsedAt: null,
  expiresAt: '2099-01-01T00:00:00.000Z',
};
const AUTHENTICATOR = {
  addedAt: '2026-01-02T10:00:00.000Z',
  lastUsedAt: null,
};
const ACCOUNT = {
  __typename: 'MyAccount',
  id: 'me',
  signInMethods: [LAPTOP, EMAIL],
  secondStepRequiredFrom: null as string | null,
  authenticatorApp: null as typeof AUTHENTICATOR | null,
  recoveryCodesLeft: 0,
  sessions: [HERE, PHONE],
  recentSignIns: [
    { ...PHONE, id: 'sign-in-1', method: 'GOOGLE', secondStep: 'AUTHENTICATOR_APP' },
    { ...HERE, id: 'sign-in-2', method: 'PASSKEY', secondStep: null },
  ],
  accessTokens: [TOKEN],
  connectedApps: [APP],
};
const MEMBERSHIPS = [
  { id: 'membership-1', businessId: 'business-1', businessName: 'Example Ltd.' },
  { id: 'membership-2', businessId: 'business-2', businessName: 'Another Ltd.' },
];
const REAUTH: TestPayload = {
  data: null,
  errors: [{ message: 'Sign in again first', extensions: { code: 'REAUTH_REQUIRED' } }],
};

type Account = typeof ACCOUNT;

/** What the server keeps, and what it was asked to do. */
let account: Account;
let asked: { operation: string; variables: object }[];
/** What the server does on a change: the fields it returns, once it has made it. */
let onChange: (
  operation: string,
  variables: Record<string, unknown>,
) => TestPayload | Promise<TestPayload>;

afterEach(() => vi.unstubAllGlobals());

beforeEach(() => {
  vi.clearAllMocks();
  resetMutationDedupe();
  account = ACCOUNT;
  current.secondStepDue = null;
  current.status = 'ACTIVE';
  asked = [];
  onChange = operation => {
    throw new Error(`Nobody expected ${operation}`);
  };
  api.fetchSignInMethods.mockResolvedValue({
    google: true,
    email: true,
    passkey: true,
  });
  passkeys.supportsPasskeys.mockReturnValue(true);
  current.environment = createTestEnvironment((operation, variables) => {
    if (operation === 'AccountQuery') {
      return { data: { myAccount: account } };
    }
    if (operation === 'UseMyMembershipsQuery') {
      return { data: { myMemberships: MEMBERSHIPS } };
    }
    asked.push({ operation, variables });
    return onChange(operation, variables);
  });
});

/** Lets the server's answers arrive, and what follows from them. */
const settle = (): Promise<void> =>
  act(async () => {
    await new Promise(resolve => setTimeout(resolve, 10));
  });

const refreshUserContext = vi.fn(async () => {});

async function open(address: string = ROUTES.ACCOUNT): Promise<HTMLDivElement> {
  const { container } = renderWithRouter(
    <UserContext.Provider
      value={{ userContext: null, setUserContext: () => {}, refreshUserContext }}
    >
      <AccountScreen />
    </UserContext.Provider>,
    { initialEntries: [address] },
  );
  await settle();
  return container;
}

/** The row of a list that says `text`. */
function row(container: HTMLElement, text: string): HTMLElement {
  const found = [...container.querySelectorAll('li')].find(item => item.textContent.includes(text));
  if (!found) {
    throw new Error(`No row says "${text}"`);
  }
  return found;
}

const dialog = (): HTMLElement => {
  const open = document.querySelector<HTMLElement>('[role="dialog"]');
  if (!open) {
    throw new Error('No dialog is open');
  }
  return open;
};

/** Confirms in the dialog that a button of a row opens. */
async function confirm(container: HTMLElement, name: string): Promise<void> {
  await clickOn(container, name);
  await clickOn(dialog(), name);
  await settle();
}

describe('ways to sign in', () => {
  it('names each one, and how it was used', async () => {
    const container = await open();

    expect(container.textContent).toContain('dana@example.com');
    expect(row(container, 'Work laptop').textContent).toContain('Never used');
    expect(row(container, 'Email link').textContent).toContain('Last used');
  });

  it('removes one, which ends the other sessions too', async () => {
    onChange = () => ({
      data: {
        removeSignInMethod: { ...ACCOUNT, signInMethods: [EMAIL], sessions: [HERE] },
      },
    });
    const container = await open();

    await confirm(row(container, 'Work laptop'), 'Remove');

    expect(asked).toEqual([
      { operation: 'UseRemoveSignInMethodMutation', variables: { id: 'method-1' } },
    ]);
    expect(container.textContent).not.toContain('Work laptop');
    expect(container.textContent).not.toContain('Safari on iOS');
    // Nobody can take away their last way in.
    expect(control(row(container, 'Email link'), 'Remove')).toBeNull();
  });

  it('leads to signing in again, and back here, when that was too long ago', async () => {
    onChange = () => REAUTH;
    const container = await open();

    await confirm(row(container, 'Work laptop'), 'Remove');

    expect(control(container, 'Sign in again')?.getAttribute('href')).toBe(
      '/login?reauth=1&returnTo=%2Faccount',
    );
    expect(toast.error).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Work laptop');
  });

  it('renames a passkey', async () => {
    onChange = (_operation, { name }) => ({
      data: { renamePasskey: { ...ACCOUNT, signInMethods: [{ ...LAPTOP, label: name }, EMAIL] } },
    });
    const container = await open();

    await clickOn(row(container, 'Work laptop'), 'Rename');
    expect(dialog().querySelector('input')?.value).toBe('Work laptop');
    await fillIn(dialog(), 'input', 'Old laptop');
    await settle();

    expect(asked[0]?.variables).toEqual({ id: 'method-1', name: 'Old laptop' });
    expect(row(container, 'Old laptop')).toBeTruthy();
    // An address and a Google account have names of their own.
    expect(control(row(container, 'Email link'), 'Rename')).toBeNull();
  });

  it('adds a passkey, named after this browser, and shows it', async () => {
    passkeys.addPasskey.mockImplementation(async (name: string) => {
      account = {
        ...ACCOUNT,
        signInMethods: [...ACCOUNT.signInMethods, { ...LAPTOP, id: 'method-3', label: name }],
      };
    });
    const container = await open();

    await clickOn(container, 'Add a passkey');
    expect(dialog().querySelector('input')?.value).toBe('Chrome on macOS');
    await fillIn(dialog(), 'input', 'Phone');
    await settle();

    expect(passkeys.addPasskey).toHaveBeenCalledExactlyOnceWith('Phone');
    expect(row(container, 'Phone').textContent).toContain('Passkey');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('keeps the dialog, with the reason, when a passkey was not added', async () => {
    passkeys.addPasskey.mockRejectedValue(new AuthApiError('PASSKEY_EXISTS'));
    const container = await open();

    await clickOn(container, 'Add a passkey');
    await fillIn(dialog(), 'input', 'Phone');

    expect(dialog().querySelector('[role="alert"]')?.textContent).toContain(
      'This device already has a passkey for your account.',
    );
  });

  it('sends a link to another address, which adds it once opened', async () => {
    api.sendSignInLink.mockResolvedValue(undefined);
    const container = await open();

    await clickOn(container, 'Add an email address');
    await fillIn(dialog(), 'input[type="email"]', 'dana@another.example');

    expect(api.sendSignInLink).toHaveBeenCalledExactlyOnceWith({
      email: 'dana@another.example',
      returnTo: ROUTES.ACCOUNT,
      add: true,
    });
    expect(dialog().textContent).toContain('We sent a link to dana@another.example.');
  });

  it('leaves for Google to add its account', async () => {
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
    api.startGoogle.mockResolvedValue('https://accounts.example/auth');
    const container = await open();

    await clickOn(container, 'Add Google');

    expect(api.startGoogle).toHaveBeenCalledExactlyOnceWith({
      returnTo: ROUTES.ACCOUNT,
      add: true,
    });
    expect(assign).toHaveBeenCalledExactlyOnceWith('https://accounts.example/auth');
    assign.mockRestore();
  });

  it('says why Google sent the person back with nothing added', async () => {
    const container = await open(`${ROUTES.ACCOUNT}?error=METHOD_IN_USE`);

    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      'This already signs in to another Accounter account.',
    );
  });

  it('offers to add only what the server and the browser have', async () => {
    api.fetchSignInMethods.mockRejectedValue(new AuthApiError('NOT_FOUND'));

    const container = await open();

    expect(container.textContent).toContain('Work laptop');
    expect(control(container, 'Add a passkey')).toBeNull();
    expect(control(container, 'Add Google')).toBeNull();
  });
});

describe('where the person is signed in', () => {
  it('ends another session, and never offers to end this one', async () => {
    onChange = () => ({ data: { endSession: { ...ACCOUNT, sessions: [HERE] } } });
    const container = await open();
    expect(control(row(container, 'This browser'), 'Sign out')).toBeNull();

    await clickOn(row(container, 'Safari on iOS'), 'Sign out');
    await settle();

    expect(asked).toEqual([{ operation: 'UseEndSessionMutation', variables: { id: 'session-2' } }]);
    expect(container.textContent).not.toContain('Safari on iOS');
    expect(control(container, 'Sign out everywhere else')).toBeNull();
  });

  it('ends all the others at once', async () => {
    onChange = () => ({ data: { endOtherSessions: { ...ACCOUNT, sessions: [HERE] } } });
    const container = await open();

    await clickOn(container, 'Sign out everywhere else');
    await clickOn(dialog(), 'Sign out');
    await settle();

    expect(asked).toEqual([{ operation: 'UseEndOtherSessionsMutation', variables: {} }]);
    expect(container.textContent).not.toContain('Safari on iOS');
  });

  it('lists the last sign-ins when asked', async () => {
    const container = await open();
    expect(container.textContent).not.toContain('GoogleAuthenticator app192.0.2.1');

    await clickOn(container, 'Recent sign-ins');

    expect(container.textContent).toContain('Safari on iOSGoogleAuthenticator app192.0.2.1');
    expect(container.textContent).toContain('Chrome on macOSPasskey192.0.2.1');
  });
});

describe('two-step sign-in', () => {
  const CODES = ['AAAA-BBBB-CCCC-DDDD', 'EEEE-FFFF-GGGG-HHHH'];
  const codesShown = (): string[] =>
    [...dialog().querySelectorAll('li')].map(({ textContent }) => textContent);

  beforeEach(() => {
    api.startAuthenticatorApp.mockResolvedValue({
      token: 'app-token',
      secret: 'JBSWY3DPEHPK3PXP',
      address: 'otpauth://totp/Accounter:dana%40example.com?secret=JBSWY3DPEHPK3PXP',
    });
  });

  it('sets up an app with its first code, and shows the recovery codes once', async () => {
    api.addAuthenticatorApp.mockImplementation(async () => {
      account = { ...ACCOUNT, authenticatorApp: AUTHENTICATOR, recoveryCodesLeft: 10 };
      return CODES;
    });
    const container = await open();

    await clickOn(container, 'Set up an authenticator app');
    // To scan, to open on a phone, and to type in.
    expect(dialog().querySelector('svg title')?.textContent).toBe(
      'QR code for your authenticator app',
    );
    expect(control(dialog(), 'Open in the app on this phone')?.getAttribute('href')).toMatch(
      /^otpauth:/,
    );
    expect(dialog().querySelector('input')?.value).toBe('JBSWY3DPEHPK3PXP');
    await fillIn(dialog(), 'input[name="code"]', '123456');
    await settle();

    expect(api.addAuthenticatorApp).toHaveBeenCalledExactlyOnceWith({
      token: 'app-token',
      code: '123456',
    });
    expect(codesShown()).toEqual(CODES);

    await clickOn(dialog(), 'I kept them');
    await settle();
    expect(document.body.innerHTML).not.toContain(CODES[0]);
    expect(row(container, 'Recovery codes').textContent).toContain('10 codes left');
  });

  it('cannot be closed while the recovery codes are on their way', async () => {
    const answer = Promise.withResolvers<string[]>();
    api.addAuthenticatorApp.mockReturnValue(answer.promise);
    const container = await open();
    await clickOn(container, 'Set up an authenticator app');
    await fillIn(dialog(), 'input[name="code"]', '123456');

    await clickOn(dialog(), 'Close');
    answer.resolve(CODES);
    await settle();

    expect(codesShown()).toEqual(CODES);
  });

  it('shows an app that was added although no answer came', async () => {
    api.addAuthenticatorApp.mockImplementation(async () => {
      account = { ...ACCOUNT, authenticatorApp: AUTHENTICATOR, recoveryCodesLeft: 10 };
      throw new AuthApiError('UNREACHABLE');
    });
    const container = await open();
    await clickOn(container, 'Set up an authenticator app');
    await fillIn(dialog(), 'input[name="code"]', '123456');
    await settle();
    expect(dialog().querySelector('[role="alert"]')?.textContent).toContain('could not be reached');

    await clickOn(dialog(), 'Close');
    await settle();

    expect(row(container, 'Authenticator app').textContent).toContain('Never used');
  });

  it('takes another code when the first one was wrong', async () => {
    api.addAuthenticatorApp.mockRejectedValueOnce(new AuthApiError('CODE_WRONG'));
    api.addAuthenticatorApp.mockResolvedValueOnce(CODES);
    const container = await open();
    await clickOn(container, 'Set up an authenticator app');

    await fillIn(dialog(), 'input[name="code"]', '000000');
    await settle();
    expect(dialog().querySelector('[role="alert"]')?.textContent).toContain('This code is wrong');
    await fillIn(dialog(), 'input[name="code"]', '123456');
    await settle();

    expect(codesShown()).toEqual(CODES);
  });

  it('leads to signing in again before an app is set up, when that was too long ago', async () => {
    api.startAuthenticatorApp.mockRejectedValue(new AuthApiError('REAUTH_REQUIRED'));
    const container = await open();

    await clickOn(container, 'Set up an authenticator app');

    expect(control(dialog(), 'Sign in again')).not.toBeNull();
    expect(dialog().querySelector('input')).toBeNull();
  });

  it('removes the app', async () => {
    account = { ...ACCOUNT, authenticatorApp: AUTHENTICATOR, recoveryCodesLeft: 10 };
    onChange = () => ({ data: { removeAuthenticatorApp: ACCOUNT } });
    const container = await open();

    await confirm(row(container, 'Authenticator app'), 'Remove');

    expect(asked).toEqual([{ operation: 'UseRemoveAuthenticatorAppMutation', variables: {} }]);
    expect(control(container, 'Set up an authenticator app')).not.toBeNull();
  });

  it('makes new recovery codes, once confirmed', async () => {
    account = { ...ACCOUNT, authenticatorApp: AUTHENTICATOR, recoveryCodesLeft: 1 };
    onChange = () => ({
      data: {
        createRecoveryCodes: {
          codes: CODES,
          account: { ...ACCOUNT, authenticatorApp: AUTHENTICATOR, recoveryCodesLeft: 9 },
        },
      },
    });
    const container = await open();
    expect(row(container, 'Recovery codes').textContent).toContain('1 code left');

    await clickOn(container, 'New codes');
    expect(asked).toEqual([]);
    await clickOn(dialog(), 'Make new codes');
    await settle();

    expect(asked).toEqual([{ operation: 'UseCreateRecoveryCodesMutation', variables: {} }]);
    expect(codesShown()).toEqual(CODES);
    await clickOn(dialog(), 'I kept them');
    expect(row(container, 'Recovery codes').textContent).toContain('9 codes left');
  });

  it('keeps the dialog while new recovery codes are on their way, and copies them', async () => {
    account = { ...ACCOUNT, authenticatorApp: AUTHENTICATOR, recoveryCodesLeft: 1 };
    const answer = Promise.withResolvers<TestPayload>();
    onChange = () => answer.promise;
    const container = await open();
    await clickOn(container, 'New codes');
    await clickOn(dialog(), 'Make new codes');
    await settle();

    await clickOn(dialog(), 'Close');
    answer.resolve({ data: { createRecoveryCodes: { codes: CODES, account } } });
    await settle();
    expect(codesShown()).toEqual(CODES);

    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    writeText.mockRejectedValueOnce(new Error('Not allowed here'));
    await clickOn(dialog(), 'Copy');
    expect(control(dialog(), 'Copied')).toBeNull();
    expect(toast.error).toHaveBeenCalledWith('Not copied: the browser did not allow it.');
    await clickOn(dialog(), 'Copy');
    expect(control(dialog(), 'Copied')).not.toBeNull();
    expect(writeText).toHaveBeenLastCalledWith(CODES.join('\n'));
  });

  describe('where everybody needs it', () => {
    const SOON = '2099-01-31T00:00:00.000Z';
    const PAST = '2020-01-31T00:00:00.000Z';
    const ENOUGH = 'Google or an emailed link is then enough to sign in to your account.';
    const NO_CODES = 'Your recovery codes stop working.';
    const LAST: TestPayload = {
      data: null,
      errors: [{ message: 'The only one', extensions: { code: 'LAST_SECOND_STEP' } }],
    };
    const WHY = 'this is the only second one you have. Add another one first.';

    it('says from when', async () => {
      account = { ...ACCOUNT, secondStepRequiredFrom: SOON };
      expect((await open()).textContent).toContain(
        `From ${new Date(SOON).toLocaleDateString()}, everybody signs in with a passkey`,
      );

      account = { ...ACCOUNT, secondStepRequiredFrom: PAST };
      expect((await open()).textContent).toContain('Everybody signs in with a passkey');
    });

    it('has recovery codes for a passkey too', async () => {
      expect(control(await open(), 'New codes')).toBeNull();

      account = { ...ACCOUNT, secondStepRequiredFrom: SOON };
      const container = await open();
      expect(row(container, 'Recovery codes').textContent).toContain('You have none.');
      expect(control(row(container, 'Recovery codes'), 'New codes')).not.toBeNull();

      // A code finishes a sign-in that began with Google or a link.
      for (const signInMethods of [[EMAIL], [LAPTOP]]) {
        account = { ...account, signInMethods };
        expect(control(await open(), 'New codes')).toBeNull();
      }
    });

    it.each([
      ['it is up to each person', null, [LAPTOP, EMAIL], `${ENOUGH} ${NO_CODES}`],
      ['the day is still ahead', SOON, [EMAIL], `${ENOUGH} ${NO_CODES}`],
      ['the day is ahead, and a passkey stays', SOON, [LAPTOP, EMAIL], ENOUGH],
      ['the day has come', PAST, [LAPTOP, EMAIL], 'Its codes will no longer sign you in.'],
    ])('says what removing the app changes when %s', async (_, requiredFrom, methods, text) => {
      account = {
        ...ACCOUNT,
        secondStepRequiredFrom: requiredFrom,
        signInMethods: methods,
        authenticatorApp: AUTHENTICATOR,
      };
      const container = await open();

      await clickOn(row(container, 'Authenticator app'), 'Remove');

      expect(dialog().querySelector('p')?.textContent).toBe(text);
    });

    it('keeps the last second step, and says why', async () => {
      account = { ...ACCOUNT, secondStepRequiredFrom: SOON, authenticatorApp: AUTHENTICATOR };
      onChange = () => LAST;
      for (const name of ['Authenticator app', 'Work laptop']) {
        const container = await open();
        await confirm(row(container, name), 'Remove');

        expect(container.querySelector('[role="alert"]')?.textContent, name).toContain(WHY);
        expect(control(container, 'Sign in again'), name).toBeNull();
        expect(row(container, name)).toBeTruthy();
      }
      expect(toast.error).not.toHaveBeenCalled();
    });

    it('counts the recovery codes again once a passkey is gone', async () => {
      account = { ...ACCOUNT, secondStepRequiredFrom: SOON, recoveryCodesLeft: 10 };
      onChange = () => ({
        data: { removeSignInMethod: { ...account, signInMethods: [EMAIL], recoveryCodesLeft: 0 } },
      });
      const container = await open();

      await confirm(row(container, 'Work laptop'), 'Remove');

      expect(container.textContent).not.toContain('codes left');
      expect(control(container, 'New codes')).toBeNull();
    });

    it('ends the reminder once something is set up', async () => {
      const add = async (): Promise<void> => {
        const container = await open();
        await clickOn(container, 'Add a passkey');
        await fillIn(dialog(), 'input', 'Phone');
        await settle();
      };
      passkeys.addPasskey.mockResolvedValue(undefined);

      await add();
      expect(refreshUserContext).not.toHaveBeenCalled();

      current.secondStepDue = SOON;
      await add();
      expect(refreshUserContext).toHaveBeenCalledOnce();
    });
  });
});

describe('connected apps', () => {
  it('says what an app may do', async () => {
    account = {
      ...ACCOUNT,
      connectedApps: [APP, { ...APP, id: 'app-2', address: 'reader.example', access: 'READ' }],
    };
    const container = await open();

    expect(row(container, 'assistant.example').textContent).toContain('Read and make changes');
    expect(row(container, 'reader.example').textContent).toContain('Only read');
  });

  it('names the website of an app before the name it gave itself, and disconnects it', async () => {
    onChange = () => ({ data: { disconnectApp: { ...ACCOUNT, connectedApps: [] } } });
    const container = await open();
    expect(row(container, 'assistant.example').querySelector('p')?.textContent).toBe(
      'assistant.example',
    );
    expect(row(container, 'assistant.example').textContent).toContain(
      'Calls itself “Totally Your Bank”',
    );

    await confirm(row(container, 'assistant.example'), 'Disconnect');

    expect(asked).toEqual([{ operation: 'UseDisconnectAppMutation', variables: { id: 'app-1' } }]);
    expect(container.textContent).toContain('No app is connected.');
  });
});

describe('access tokens', () => {
  const created = (): TestPayload => ({
    data: {
      createAccessToken: {
        token: 'acct_pat_secret',
        account: {
          ...ACCOUNT,
          accessTokens: [TOKEN, { ...TOKEN, id: 'token-2', name: 'Backup', businessIds: null }],
        },
      },
    },
  });

  it('says what each one may do, where, and until when', async () => {
    const facts = row(await open(), 'Monthly export').textContent;

    expect(facts).toContain('…wxyz');
    expect(facts).toContain('Only read');
    expect(facts).toContain('Another Ltd.');
    expect(facts).toContain('Expires');
  });

  it('marks one that expired', async () => {
    account = {
      ...ACCOUNT,
      accessTokens: [{ ...TOKEN, expiresAt: '2020-01-01T00:00:00.000Z' }],
    };

    expect(row(await open(), 'Monthly export').textContent).toContain('Expired');
  });

  it('makes one that can only read, everywhere, for 90 days, unless told otherwise', async () => {
    onChange = created;
    const container = await open();

    await clickOn(container, 'New token');
    await fillIn(dialog(), 'input[name="name"]', 'Backup');
    await settle();

    expect(asked).toEqual([
      {
        operation: 'UseCreateAccessTokenMutation',
        variables: {
          input: { name: 'Backup', access: 'READ', expiresInDays: 90, businessIds: null },
        },
      },
    ]);
    // The one time it can be seen.
    expect(dialog().querySelector('input')?.value).toBe('acct_pat_secret');
    await clickOn(dialog(), 'Done');
    expect(document.body.innerHTML).not.toContain('acct_pat_secret');
    expect(row(container, 'Backup').textContent).toContain('All your businesses');
  });

  it('makes one for chosen businesses, and at least one', async () => {
    onChange = created;
    const container = await open();
    await clickOn(container, 'New token');
    const checkbox = (name: string): HTMLElement =>
      [...dialog().querySelectorAll('label')]
        .find(label => label.textContent === name)!
        .querySelector('[role="checkbox"]')!;

    await act(async () => checkbox('All of them, also ones you join later').click());
    await fillIn(dialog(), 'input[name="name"]', 'Backup');
    expect(dialog().textContent).toContain('Choose at least one business');
    expect(asked).toEqual([]);

    await act(async () => checkbox('Example Ltd.').click());
    await fillIn(dialog(), 'input[name="name"]', 'Backup');
    await settle();

    expect(asked[0]?.variables).toMatchObject({ input: { businessIds: ['business-1'] } });
  });

  it('leads to signing in again when that was too long ago', async () => {
    onChange = () => REAUTH;
    const container = await open();

    await clickOn(container, 'New token');
    await fillIn(dialog(), 'input[name="name"]', 'Backup');
    await settle();

    expect(control(dialog(), 'Sign in again')).not.toBeNull();
  });

  it('revokes one', async () => {
    onChange = () => ({ data: { revokeAccessToken: { ...ACCOUNT, accessTokens: [] } } });
    const container = await open();

    await confirm(row(container, 'Monthly export'), 'Revoke');

    expect(asked).toEqual([
      { operation: 'UseRevokeAccessTokenMutation', variables: { id: 'token-1' } },
    ]);
    expect(container.textContent).toContain('No tokens yet.');
  });
});

it('is there for somebody in no business too, who has no app around it', async () => {
  current.status = 'NO_WORKSPACE';
  const { container } = renderWithRouter(<WelcomeAccountPage />);
  await settle();

  expect(row(container, 'Work laptop')).toBeTruthy();
  expect(control(container, 'Back')?.getAttribute('href')).toBe(ROUTES.WELCOME);
  // The server makes no token for them, but an earlier one can still be revoked.
  expect(control(container, 'New token')).toBeNull();
  expect(control(row(container, 'Monthly export'), 'Revoke')).not.toBeNull();
});

it('says when the account did not load', async () => {
  current.environment = createTestEnvironment(() => ({
    data: null,
    errors: [{ message: 'Something went wrong' }],
  }));

  const container = await open();

  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    'Failed to load your account',
  );
});
