import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MUTATION_DEDUPE_WINDOW_MS, resetMutationDedupe } from '../../../../../helpers/mutation-dedupe.js';
import { createTestEnvironment } from '../../../../../relay/testing-environment.js';
import { renderWithRouter } from '../../../../../test-utils/render-with-router.js';
import { IssueReviewDialog } from '../issue-review-dialog.js';
import { REVIEW_MS } from '../use-issue-review.js';
import {
  ALL_ISSUED,
  answer,
  button,
  createIssueServer,
  documentFor,
  escape,
  pass,
  press,
  read,
  tick,
} from './issue-server.js';

const { current } = vi.hoisted(() => ({ current: { environment: null as unknown } }));
vi.mock('../../../../../relay/environment.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  getRelayEnvironment: () => current.environment,
  useCurrentRelayEnvironment: () => current.environment,
}));

const ISSUE = /^Issue and email/;
const ISSUING = 'UseIssueMonthlyDocumentsMutation';

let issue: ReturnType<typeof createIssueServer>;
const onClose = vi.fn();
const onSent = vi.fn();

/** Opens it, and returns what closes it. */
const open = async (...names: string[]): Promise<() => void> => {
  const { unmount } = renderWithRouter(
    <IssueReviewDialog
      documents={names.map(name => documentFor(name))}
      onClose={onClose}
      onSent={onSent}
    />,
  );
  await answer();
  return unmount;
};
const text = () => document.body.textContent ?? '';
const clientsSent = () =>
  issue
    .sent(ISSUING)
    .map(({ generateDocumentsInfo }) =>
      (generateDocumentsInfo as { client: { name: string } }[]).map(({ client }) => client.name),
    );

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  resetMutationDedupe();
  issue = createIssueServer();
  current.environment = createTestEnvironment(issue.server);
  return () => vi.useRealTimers();
});

describe('what is shown before anything is sent', () => {
  it('is each document: for whom, for how much, and who gets it', async () => {
    await open('Acme', 'Globex');
    await read();
    expect(text()).toContain('Acme');
    expect(text()).toContain('$1,000');
    expect(text()).toContain('billing@Acme.test');
    expect(text()).toContain('billing@Globex.test');
    expect(text()).toContain('$2,000');
    expect(issue.sent(ISSUING)).toEqual([]);
  });

  it('leaves out what has a problem, and sends the others', async () => {
    issue.state.found = { Acme: { problems: ['The contract was already billed: 60001'] } };
    await open('Acme', 'Globex');
    await read();
    expect(text()).toContain('The contract was already billed: 60001');
    await press('Issue and email 1 document');
    await answer();
    expect(clientsSent()).toEqual([['Globex']]);
  });

  it('has nothing to press when every document has a problem', async () => {
    issue.state.found = { Acme: { problems: ['The document has no amount'] } };
    await open('Acme');
    await read();
    expect(button(ISSUE)).toBeUndefined();
  });

  it('holds the button back until the warnings are ticked off', async () => {
    issue.state.found = {
      Globex: { warnings: ['The contract ended on 2026-11-30', 'The contract is no longer active'] },
    };
    await open('Acme', 'Globex');
    await read();
    // What needs a look comes first
    expect(text().indexOf('Globex')).toBeLessThan(text().indexOf('Acme'));
    expect(button(ISSUE)?.disabled).toBe(true);
    await tick(/I looked at the 2 warnings/);
    expect(button(ISSUE)?.disabled).toBe(false);
    await press(ISSUE);
    await answer();
    expect(clientsSent()).toEqual([['Acme', 'Globex']]);
  });

  it('sends nothing that could not be checked', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    issue.state.answerChecks = () => {
      throw new Error('offline');
    };
    await open('Acme');
    await read();
    expect(text()).toContain("Couldn't check the documents");
    expect(text()).toContain('offline');
    expect(button(ISSUE)?.disabled).toBe(true);

    issue.state.answerChecks = null;
    await press('Try again');
    await read();
    await press(ISSUE);
    await answer();
    expect(clientsSent()).toEqual([['Acme']]);
  });

  it('asks each time it opens, and not what was answered a moment ago', async () => {
    const close = await open('Acme');
    close();
    issue.state.found = { Acme: { problems: ['Issued by someone else meanwhile'] } };
    await open('Acme');
    await read();
    expect(text()).toContain('Issued by someone else meanwhile');
  });

  it('settles a document that was not confirmed, and checks again', async () => {
    issue.state.found = {
      Acme: { problems: ['It is not known yet whether it was issued'], isUnconfirmed: true },
    };
    await open('Acme');
    await read();
    await press('Look in Green Invoice');
    await read();
    expect(issue.sent('UseCheckUnconfirmedDocumentsMutation')).toHaveLength(1);
    expect(text()).not.toContain('It is not known yet');
    expect(button(ISSUE)?.disabled).toBe(false);
  });
});

describe('pressing the button', () => {
  it('sends once for a double click', async () => {
    await open('Acme');
    await read();
    await press(ISSUE, 2);
    await pass(5000);
    expect(clientsSent()).toEqual([['Acme']]);
    expect(onSent).toHaveBeenCalledTimes(1);
  });

  it('sends once however long the dialog takes to close', async () => {
    await open('Acme');
    await read();
    await press(ISSUE);
    await pass(MUTATION_DEDUPE_WINDOW_MS * 2);
    await press(ISSUE, 2);
    await pass(5000);
    expect(clientsSent()).toEqual([['Acme']]);
  });

  it('is not possible with the second click of the double click that opened it', async () => {
    await open('Acme');
    for (const passed of [0, 100, 300, REVIEW_MS - 500]) {
      await pass(passed);
      expect(button(ISSUE)?.disabled).toBe(true);
      await press(ISSUE);
    }
    await pass(5000);
    expect(issue.sent(ISSUING)).toEqual([]);
    expect(button(ISSUE)?.disabled).toBe(false);
  });

  it('is not possible with the key that opened it: nothing in it has the focus', async () => {
    await open('Acme');
    await read();
    expect(document.activeElement?.getAttribute('role')).toBe('dialog');
  });

  it('closes the dialog once every document was issued', async () => {
    await open('Acme', 'Globex');
    await read();
    await press(ISSUE);
    await answer();
    expect(onSent).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('leaves the dialog open while they are issued, and nothing in it to press', async () => {
    let finish = (_payload: typeof ALL_ISSUED) => {};
    issue.state.answerIssuing = () => new Promise(resolve => (finish = resolve));
    await open('Acme');
    await read();
    await press(ISSUE);
    await pass(60_000);
    expect(button(ISSUE)?.disabled).toBe(true);
    expect(button('Cancel')?.disabled).toBe(true);
    await escape();
    expect(onClose).not.toHaveBeenCalled();

    finish(ALL_ISSUED);
    await answer();
    expect(onSent).toHaveBeenCalledTimes(1);
  });

  const answerWith = (failure: string, unconfirmedCount: number) => {
    const { issueGreenInvoiceDocuments } = ALL_ISSUED.data as {
      issueGreenInvoiceDocuments: object;
    };
    issue.state.answerIssuing = () => ({
      data: {
        issueGreenInvoiceDocuments: {
          ...issueGreenInvoiceDocuments,
          errors: [failure],
          unconfirmedCount,
        },
      },
    });
  };

  it('says which were not issued and why, and does not offer to send them again', async () => {
    answerWith('Globex: Green Invoice refused the document: no tax id', 0);
    await open('Acme', 'Globex');
    await read();
    await press(ISSUE);
    await answer();
    expect(text()).toContain('1 of 2 documents issued');
    expect(text()).toContain('Globex: Green Invoice refused the document: no tax id');
    expect(button(ISSUE)).toBeUndefined();
    expect(onSent).not.toHaveBeenCalled();
    await press(/^Close$/);
    expect(onSent).toHaveBeenCalledTimes(1);
  });

  it('does not say that nothing was issued when one may have been', async () => {
    answerWith('Acme: This document is being issued right now', 1);
    await open('Acme');
    await read();
    await press(ISSUE);
    await answer();
    expect(text()).toContain("It isn't known yet whether the document was issued");
    expect(text()).not.toContain('No document was issued');
  });

  it('does not take a lost answer for a failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    issue.state.answerIssuing = () => {
      throw new Error('Failed to fetch');
    };
    await open('Acme');
    await read();
    await press(ISSUE);
    await answer();
    expect(text()).toContain("It isn't known yet whether the document was issued");
    expect(button(ISSUE)).toBeUndefined();
    await pass(5000);
    expect(issue.sent(ISSUING)).toHaveLength(1);
  });
});
