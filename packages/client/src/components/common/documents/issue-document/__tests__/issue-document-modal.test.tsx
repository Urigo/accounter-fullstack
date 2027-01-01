import { act } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { createTestEnvironment } from '../../../../../relay/testing-environment.js';
import { renderWithRouter } from '../../../../../test-utils/render-with-router.js';
import {
  button,
  createIssueServer,
  documentFor,
  escape,
  pass,
  press,
  read,
  tick,
} from '../../issue-review/__tests__/issue-server.js';
import { IssueDocumentModal } from '../issue-document-modal.js';

const { current } = vi.hoisted(() => ({ current: { environment: null as unknown } }));
vi.mock('../../../../../relay/environment.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  getRelayEnvironment: () => current.environment,
  useCurrentRelayEnvironment: () => current.environment,
}));

const ISSUE = /^Issue (and email|without emailing)$/;
const document_ = documentFor('Acme');

let issue: ReturnType<typeof createIssueServer>;
const onClose = vi.fn();
const onIssue = vi.fn<(document: unknown, email: unknown) => Promise<boolean>>();

const open = () =>
  renderWithRouter(
    <IssueDocumentModal document={document_} onClose={onClose} onIssue={onIssue} />,
  );
const text = () => document.body.textContent ?? '';

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  onIssue.mockResolvedValue(true);
  issue = createIssueServer();
  current.environment = createTestEnvironment(issue.server);
  return () => vi.useRealTimers();
});

it('emails nobody unless asked to, and says so', async () => {
  open();
  await read();
  expect(text()).not.toContain('billing@Acme.test');
  await press('Issue without emailing');
  expect(onIssue.mock.calls).toEqual([[document_, { sendEmail: false }]]);
});

it('shows who it is emailed to before it is, and sends the message', async () => {
  open();
  await read();
  await tick(/Email it to the client/);
  // Another question, so another answer to read
  expect(button(ISSUE)?.disabled).toBe(true);
  await read();
  expect(text()).toContain('billing@Acme.test');
  expect(issue.sent('UseDocumentIssueChecksQuery').map(({ sendEmail }) => sendEmail)).toEqual([
    false,
    true,
  ]);

  const message = document.querySelector('textarea')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
      message,
      'Thank you',
    );
    message.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await press('Issue and email');
  expect(onIssue.mock.calls).toEqual([
    [document_, { sendEmail: true, emailContent: 'Thank you', attachment: true }],
  ]);
});

it('issues once for a double click, and cannot be closed meanwhile', async () => {
  onIssue.mockReturnValue(new Promise(() => undefined));
  open();
  await read();
  await press(ISSUE, 2);
  await pass(5000);
  expect(button(ISSUE)?.disabled).toBe(true);
  expect(button('Cancel')?.disabled).toBe(true);
  await escape();
  expect(onClose).not.toHaveBeenCalled();
  expect(onIssue).toHaveBeenCalledTimes(1);
});

it('asks for another look when emailing it brings another warning', async () => {
  issue.state.found = { Acme: { warnings: ['A similar document was issued this week'] } };
  open();
  await read();
  await tick(/I looked at the warning/);
  expect(button(ISSUE)?.disabled).toBe(false);

  issue.state.found = { Acme: { warnings: ['There is no email address for the client'] } };
  await tick(/Email it to the client/);
  await read();
  expect(text()).toContain('There is no email address for the client');
  expect(button(ISSUE)?.disabled).toBe(true);
  await tick(/I looked at the warning/);
  expect(button(ISSUE)?.disabled).toBe(false);
});

it('cannot issue what has a problem', async () => {
  issue.state.found = { Acme: { problems: ['The document has no amount'] } };
  open();
  await read();
  expect(text()).toContain('The document has no amount');
  expect(button(ISSUE)).toBeUndefined();
});

it('stays open when it was not issued, and checks before another try', async () => {
  onIssue.mockImplementation(async () => {
    issue.state.found = {
      Acme: { problems: ['It is not known yet whether it was issued'], isUnconfirmed: true },
    };
    return false;
  });
  open();
  await read();
  await press(ISSUE);
  // What was found before the first try says nothing about a second one
  expect(button(ISSUE)?.disabled).toBe(true);
  await read();
  expect(onClose).not.toHaveBeenCalled();
  expect(text()).toContain('It is not known yet whether it was issued');
  expect(button(ISSUE)).toBeUndefined();

  // It turns out that it was not issued
  await press('Look in Green Invoice');
  await read();
  onIssue.mockResolvedValue(true);
  await press(ISSUE);
  expect(onIssue).toHaveBeenCalledTimes(2);
});
