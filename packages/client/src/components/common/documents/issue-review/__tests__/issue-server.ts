import { act } from 'react';
import { vi } from 'vitest';
import type { DocumentIssueCheck } from '../../../../../hooks/use-document-issue-checks.js';
import type { TestPayload, TestServer } from '../../../../../relay/testing-environment.js';
import type { PreviewDocumentInput } from '../../../forms/issue-document/types/document.js';
import { REVIEW_MS } from '../use-issue-review.js';

// What the tests of the dialogs that issue documents share: a server that never issues anything.

export const documentFor = (name: string, more: object = {}): PreviewDocumentInput =>
  ({
    type: 'PROFORMA',
    language: 'ENGLISH',
    currency: 'USD',
    vatType: 'EXEMPT',
    date: '2027-01-01',
    description: `Plan of ${name}`,
    client: { id: name, name },
    income: [{ price: 1000, quantity: 1, currency: 'USD', vatType: 'EXEMPT', description: 'Plan' }],
    ...more,
  }) as PreviewDocumentInput;

/** What issuing answers when every document went out. */
export const ALL_ISSUED: TestPayload = {
  data: {
    issueGreenInvoiceDocuments: {
      __typename: 'GenerateDocumentsResult',
      success: true,
      errors: [],
      unconfirmedCount: 0,
    },
  },
};

export function createIssueServer() {
  const requests: { name: string; variables: Record<string, unknown> }[] = [];
  const state = {
    /** What is found about a client's document, apart from who gets it. */
    found: {} as Record<string, Partial<DocumentIssueCheck>>,
    /** Answers the checks instead, such as by throwing. */
    answerChecks: null as (() => TestPayload) | null,
    answerIssuing: (): TestPayload | Promise<TestPayload> => ALL_ISSUED,
  };
  const server: TestServer = (name, variables) => {
    requests.push({ name, variables });
    if (name === 'UseDocumentIssueChecksQuery') {
      const { documents, sendEmail } = variables as {
        documents: PreviewDocumentInput[];
        sendEmail: boolean;
      };
      return (
        state.answerChecks?.() ?? {
          data: {
            documentIssueChecks: documents.map(({ client }) => ({
              __typename: 'DocumentIssueCheck',
              recipients: sendEmail ? [`billing@${client?.name}.test`] : [],
              problems: [],
              warnings: [],
              isUnconfirmed: false,
              ...state.found[client?.name ?? ''],
            })),
          },
        }
      );
    }
    if (name === 'UseCheckUnconfirmedDocumentsMutation') {
      state.found = {};
      return {
        data: {
          checkUnconfirmedDocuments: {
            __typename: 'UnconfirmedDocumentsCheck',
            saved: [],
            notIssuedCount: 1,
            unconfirmed: [],
          },
        },
      };
    }
    return state.answerIssuing();
  };
  return {
    server,
    state,
    /** The variables of each request of this name, in order. */
    sent: (name: string) =>
      requests.filter(request => request.name === name).map(({ variables }) => variables),
  };
}

/** Lets that much time pass. What it brings is drawn at the end of it. */
export async function pass(ms: number): Promise<void> {
  await act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
}

/** Lets the server answer, and what follows from that: a request can lead to another. */
export async function answer(): Promise<void> {
  for (let i = 0; i < 4; i += 1) {
    await pass(5);
  }
}

/** Lets the server answer, and what was drawn then be on the screen for long enough. */
export async function read(): Promise<void> {
  await answer();
  await pass(REVIEW_MS);
}

export const button = (name: RegExp | string): HTMLButtonElement | undefined =>
  [...document.querySelectorAll('button')].find(({ textContent }) =>
    typeof name === 'string' ? textContent?.trim() === name : name.test(textContent ?? ''),
  );

/** Presses it `times` in a row, before the screen is drawn again. */
export async function press(name: RegExp | string, times = 1): Promise<void> {
  const found = button(name);
  if (!found) {
    throw new Error(`No button ${name}`);
  }
  await act(async () => {
    for (let i = 0; i < times; i += 1) {
      found.click();
    }
  });
}

/** Ticks or unticks the box with this label. */
export async function tick(label: RegExp): Promise<void> {
  const found = [...document.querySelectorAll('label')].find(({ textContent }) =>
    label.test(textContent ?? ''),
  );
  if (!found) {
    throw new Error(`No box ${label}`);
  }
  await act(async () => document.getElementById(found.htmlFor)!.click());
}

/** Presses Escape where the focus is. */
export const escape = (): Promise<void> =>
  act(
    async () =>
      void document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      ),
  );
