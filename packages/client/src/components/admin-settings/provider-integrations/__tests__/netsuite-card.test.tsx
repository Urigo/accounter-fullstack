import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProviderKey } from '../../../../gql/schema-types.js';
import type { ProviderCredentialStatus } from '../../../../hooks/use-provider-credentials.js';
import { answerError } from '../../../../helpers/response-error.js';
import { NetSuiteCard, netSuiteFormSchema } from '../netsuite-card.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Connection = {
  data:
    | {
        id: string;
        accountId: string;
        subsidiaries: { id: string; name: string; countryCode: string | null; currency: string | null }[];
      }
    | undefined;
  fetching: boolean;
  error: Error | undefined;
  check: () => void;
};

const { connection, check } = vi.hoisted(() => {
  const check = vi.fn<() => void>();
  return {
    check,
    connection: { current: { data: undefined, fetching: false, error: undefined, check } as Connection },
  };
});

vi.mock('../../../../hooks/use-netsuite-connection.js', () => ({
  useNetSuiteConnection: () => connection.current,
}));
vi.mock('../../../../hooks/use-set-netsuite-credentials.js', () => ({
  useSetNetSuiteCredentials: () => ({ fetching: false, setCredentials: vi.fn() }),
}));
vi.mock('../../../../hooks/use-delete-provider-credentials.js', () => ({
  useDeleteProviderCredentials: () => ({ fetching: false, deleteCredentials: vi.fn() }),
}));

const connected: ProviderCredentialStatus = {
  id: 'NETSUITE',
  provider: ProviderKey.Netsuite,
  configuredAt: '2026-12-16T10:00:00.000Z',
  businessId: null,
  business: null,
  prepaidCreditsTaxCategoryId: null,
  prepaidCreditsTaxCategory: null,
  feesTaxCategoryId: null,
  feesTaxCategory: null,
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  check.mockReset();
  connection.current = { data: undefined, fetching: false, error: undefined, check };
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(status?: typeof connected) {
  act(() =>
    root.render(
      <MemoryRouter>
        <NetSuiteCard status={status} onSuccess={() => undefined} />
      </MemoryRouter>,
    ),
  );
}

function button(text: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll('button')].find(b => b.textContent === text);
}

describe('NetSuiteCard', () => {
  it('offers to connect when no credentials are saved', () => {
    render();
    expect(container.textContent).toContain('Not connected');
    expect(button('Connect')).toBeDefined();
    expect(button('Test connection')).toBeUndefined();
    expect(button('Disconnect')).toBeUndefined();
  });

  it('reads NetSuite only when asked, and lists what the role sees', () => {
    render(connected);
    expect(container.textContent).toContain('Connected');
    expect(check).not.toHaveBeenCalled();

    act(() => button('Test connection')!.click());
    expect(check).toHaveBeenCalledTimes(1);

    connection.current = {
      data: {
        id: '1234567',
        accountId: '1234567',
        subsidiaries: [
          { id: '41', name: 'Israel', countryCode: 'IL', currency: 'USD' },
          { id: '45', name: 'Acme Labs', countryCode: 'IL', currency: 'ILS' },
        ],
      },
      fetching: false,
      error: undefined,
      check,
    };
    render(connected);

    expect(container.textContent).toContain('Account 1234567, 2 subsidiaries:');
    expect(container.textContent).toContain('Acme Labs (IL, ILS)');
    expect(button('Replace credentials')).toBeDefined();
  });

  it('shows why NetSuite refused, in the words of the server', () => {
    render(connected);
    act(() => button('Test connection')!.click());
    connection.current = {
      data: undefined,
      fetching: false,
      error: answerError([{ message: 'NetSuite refused the token request (status 401)' }]),
      check,
    };
    render(connected);

    expect(container.textContent).toContain('NetSuite did not answer');
    expect(container.textContent).toContain('NetSuite refused the token request (status 401)');
  });
});

describe('netSuiteFormSchema', () => {
  const valid = {
    accountId: '1234567_SB1',
    clientId: 'client-id',
    certificateId: 'certificate-id',
    privateKey: '-----BEGIN PRIVATE KEY-----\nMIIE\n-----END PRIVATE KEY-----',
  };

  it('accepts a private key and a sandbox account ID', () => {
    expect(netSuiteFormSchema.safeParse(valid).success).toBe(true);
  });

  it('refuses a certificate pasted in place of the key', () => {
    const result = netSuiteFormSchema.safeParse({
      ...valid,
      privateKey: '-----BEGIN CERTIFICATE-----\nMIIE\n-----END CERTIFICATE-----',
    });
    expect(result.success).toBe(false);
  });

  it('refuses an account URL in place of the ID', () => {
    expect(
      netSuiteFormSchema.safeParse({ ...valid, accountId: '1234567.app.netsuite.com' }).success,
    ).toBe(false);
  });
});
