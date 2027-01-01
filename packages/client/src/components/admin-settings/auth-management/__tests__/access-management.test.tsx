import { act, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetMutationDedupe } from '../../../../helpers/mutation-dedupe.js';
import {
  createTestEnvironment,
  type TestPayload,
} from '../../../../relay/testing-environment.js';
import { clickOn, control, fillIn } from '../../../../test-utils/forms.js';
import { renderWithRouter } from '../../../../test-utils/render-with-router.js';
import { ApiKeysTab } from '../api-keys-tab.js';
import { BusinessUsersTab } from '../business-users-tab.js';
import { InvitationsTab } from '../invitations-tab.js';

/** Who and what can reach a business: its members, invitations and API keys, over Relay's store. */

const { current, toast } = vi.hoisted(() => ({
  current: { environment: null as unknown },
  toast: { success: vi.fn(), error: vi.fn(), loading: vi.fn(), dismiss: vi.fn() },
}));

vi.mock('../../../../relay/environment.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  getRelayEnvironment: () => current.environment,
  useCurrentRelayEnvironment: () => current.environment,
}));
vi.mock('../../../../hooks/use-viewer.js', () => ({
  useSessionViewer: () => ({ viewer: { email: 'dana@example.com' }, fetching: false }),
}));
vi.mock('sonner', () => ({ toast }));

// The browser's own list, which a test can change: Radix's opens on pointer events and measures.
vi.mock('../../../ui/select.js', () => ({
  Select: ({
    value,
    onValueChange,
    children,
  }: {
    value: string;
    onValueChange: (value: string) => void;
    children: ReactNode;
  }) => (
    <select value={value} onChange={event => onValueChange(event.target.value)}>
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => children,
  SelectItem: (props: ComponentProps<'option'>) => <option {...props} />,
}));

let asked: { operation: string; variables: object }[];
let answers: Record<string, TestPayload['data']>;
/** What the server says to the first changes, one each, before it answers as in `answers`. */
let refusals: TestPayload[];

beforeEach(() => {
  vi.clearAllMocks();
  resetMutationDedupe();
  asked = [];
  answers = {};
  refusals = [];
  current.environment = createTestEnvironment((operation, variables) => {
    if (operation.endsWith('Mutation')) {
      asked.push({ operation, variables });
      const refusal = refusals.shift();
      if (refusal) {
        return refusal;
      }
    }
    return { data: answers[operation] };
  });
});

const settle = (): Promise<void> =>
  act(async () => {
    await new Promise(resolve => setTimeout(resolve, 10));
  });

async function open(tab: ReactElement): Promise<HTMLDivElement> {
  const { container } = renderWithRouter(tab);
  await settle();
  return container;
}

const row = (container: HTMLElement, text: string): HTMLElement =>
  [...container.querySelectorAll('tr')].find(line => line.textContent.includes(text))!;

const dialog = (): HTMLElement => document.querySelector<HTMLElement>('[role="dialog"]')!;

/** Picks an option of a list in the open dialog. */
const choose = (value: string, list = 0): Promise<void> =>
  act(async () => {
    const select = dialog().querySelectorAll('select')[list]!;
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });

describe('members', () => {
  const OMER = { id: 'user-2', email: 'omer@example.com', name: 'Omer', roleId: 'employee' };

  beforeEach(() => {
    answers.BusinessUsersTabQuery = {
      listBusinessUsers: [
        { id: 'user-1', email: 'dana@example.com', name: 'Dana', roleId: 'business_owner' },
        OMER,
      ],
    };
  });

  it("changes somebody's role, and shows it", async () => {
    answers.UseChangeBusinessUserRoleMutation = {
      changeBusinessUserRole: { id: 'user-2', roleId: 'accountant' },
    };
    const container = await open(<BusinessUsersTab />);
    expect(row(container, 'Omer').textContent).toContain('Employee');

    await clickOn(row(container, 'Omer'), 'Change role');
    expect(dialog().textContent).toContain('Change the role of Omer (omer@example.com)');
    // Nothing to save before another one is picked.
    expect(control(dialog(), 'Save')).toHaveProperty('disabled', true);
    await choose('accountant');
    await clickOn(dialog(), 'Save');
    await settle();

    expect(asked).toEqual([
      {
        operation: 'UseChangeBusinessUserRoleMutation',
        variables: { userId: 'user-2', roleId: 'accountant' },
      },
    ]);
    expect(row(container, 'Omer').textContent).toContain('Accountant');
    expect(dialog()).toBeNull();
  });

  it('offers nobody to change their own', async () => {
    const container = await open(<BusinessUsersTab />);

    expect(control(row(container, 'Dana'), 'Change role')).toBeNull();
    expect(control(row(container, 'Dana'), 'Remove User')).not.toBeNull();
  });

  it('says when they are no longer a member', async () => {
    answers.UseChangeBusinessUserRoleMutation = { changeBusinessUserRole: null };
    const container = await open(<BusinessUsersTab />);

    await clickOn(row(container, 'Omer'), 'Change role');
    await choose('accountant');
    await clickOn(dialog(), 'Save');
    await settle();

    expect(toast.error).toHaveBeenCalledWith(
      'Error',
      expect.objectContaining({
        description: 'They no longer have access to this business.',
      }),
    );
    expect(row(container, 'Omer').textContent).toContain('Employee');
  });
});

describe('invitations', () => {
  const invitation = {
    id: 'invitation-1',
    email: 'noa@example.com',
    roleId: 'employee',
    emailSentAt: null,
    expiresAt: '2099-01-01T00:00:00.000Z',
  };
  const invited = (emailSent: boolean) => ({
    createInvitation: { ...invitation, emailSent, token: 'invitation-token' },
  });

  beforeEach(() => {
    answers.InvitationsTabQuery = {
      listInvitations: [
        invitation,
        {
          ...invitation,
          id: 'invitation-2',
          email: 'gal@example.com',
          emailSentAt: '2026-01-02T10:00:00.000Z',
        },
      ],
    };
  });

  it('says which were emailed', async () => {
    const container = await open(<InvitationsTab />);

    expect(row(container, 'noa@example.com').textContent).toContain('Not emailed');
    expect(row(container, 'gal@example.com').textContent).toContain('Emailed ');
  });

  it.each([
    [true, 'We emailed the invitation to noa@example.com.'],
    [false, 'The invitation was not emailed: send this link to noa@example.com yourself.'],
  ])('gives the link to copy, and says whether it was emailed: %s', async (emailSent, text) => {
    answers.UseCreateInvitationMutation = invited(emailSent);
    const container = await open(<InvitationsTab />);

    await clickOn(container, 'Invite User');
    await choose('accountant');
    await fillIn(dialog(), 'input[type="email"]', 'noa@example.com');
    await settle();

    expect(asked[0]?.variables).toEqual({
      email: 'noa@example.com',
      roleId: 'accountant',
      inviteRemovedMember: false,
    });
    expect(dialog().textContent).toContain(text);
    expect(dialog().querySelector('input')?.value).toBe(
      `${window.location.origin}/accept-invitation/invitation-token`,
    );
  });

  it('asks whose address it is, when somebody who was removed signs in with it', async () => {
    const refusal = {
      data: null,
      errors: [{ message: 'Removed before', extensions: { code: 'REMOVED_MEMBER' } }],
    };
    refusals = [refusal, refusal];
    answers.UseCreateInvitationMutation = invited(true);
    const container = await open(<InvitationsTab />);

    await clickOn(container, 'Invite User');
    await choose('accountant');
    await fillIn(dialog(), 'input[type="email"]', 'noa@example.com');
    await settle();
    expect(dialog().textContent).toContain('Is noa@example.com still the same person?');
    expect(toast.error).not.toHaveBeenCalled();

    // Back to what they typed, which asks the same again.
    await clickOn(dialog(), 'Back');
    expect(dialog().querySelector('input')?.value).toBe('noa@example.com');
    await clickOn(dialog(), 'Create Invitation');
    await settle();

    await clickOn(dialog(), 'Yes, invite them');
    await settle();
    expect(asked.map(({ variables }) => variables)).toEqual(
      [false, false, true].map(inviteRemovedMember => ({
        email: 'noa@example.com',
        roleId: 'accountant',
        inviteRemovedMember,
      })),
    );
    expect(dialog().textContent).toContain('We emailed the invitation to noa@example.com.');
  });
});

describe('API keys', () => {
  const key = {
    id: 'key-1',
    name: 'Production scraper',
    roleId: 'scraper',
    hint: 'wxyz',
    expiresAt: '2099-01-01T00:00:00.000Z',
    lastUsedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  it('tell them apart by their last characters, and mark the ones that expired', async () => {
    answers.ApiKeysTabQuery = {
      listApiKeys: [
        key,
        { ...key, id: 'key-2', name: 'Old scraper', expiresAt: '2020-01-01T00:00:00.000Z' },
        // From before keys had a hint and an end.
        { ...key, id: 'key-3', name: 'First scraper', hint: null, expiresAt: null },
      ],
    };

    const container = await open(<ApiKeysTab />);

    expect(row(container, 'Production scraper').textContent).toContain('…wxyz');
    expect(row(container, 'Production scraper').textContent).not.toContain('Expired');
    expect(row(container, 'Old scraper').textContent).toContain('Expired');
    expect(row(container, 'First scraper').textContent).not.toContain('…');
  });

  it('expire in a year unless told otherwise, and are shown once', async () => {
    answers.ApiKeysTabQuery = { listApiKeys: [] };
    answers.UseGenerateApiKeyMutation = {
      generateApiKey: { apiKey: 'the-secret-key', record: key },
    };
    const container = await open(<ApiKeysTab />);

    await clickOn(container, 'Generate New Key');
    await fillIn(dialog(), 'input[name="name"]', 'Production scraper');
    await settle();

    expect(asked[0]?.variables).toEqual({
      name: 'Production scraper',
      roleId: 'scraper',
      expiresInDays: 365,
    });
    expect(dialog().querySelector('input')?.value).toBe('the-secret-key');
    await clickOn(dialog(), 'Done');
    expect(document.body.innerHTML).not.toContain('the-secret-key');

    await clickOn(container, 'Generate New Key');
    await choose('90', 1);
    await fillIn(dialog(), 'input[name="name"]', 'Production scraper');
    await settle();
    expect(asked[1]?.variables).toMatchObject({ expiresInDays: 90 });
  });
});
