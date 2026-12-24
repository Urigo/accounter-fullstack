import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DiscussionKind,
  DocumentType,
} from '../../../../gql/graphql.js';
import { onDiscussionsChanged } from '../discussion-changes.js';
import { StartChargeDiscussionDialog } from '../start-charge-discussion-dialog.js';
import { BUSINESS_ID } from './discussion-fixtures.js';
import { chooseOption, submit, writeText } from './discussion-helpers.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type QueryOptions = {
  query: unknown;
  variables: Record<string, unknown>;
};

const { useQueryMock, startMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn<(options: QueryOptions) => unknown>(),
  startMock: vi.fn<(variables: unknown) => Promise<unknown>>(),
}));

vi.mock('../../../../relay/form-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useFormQuery: (await import('../../../../relay/testing.js')).mockedFormQuery(useQueryMock),
}));
vi.mock('../../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../../relay/testing.js')).mockedSectionQuery(useQueryMock),
}));
vi.mock('../../../../hooks/use-start-discussion.js', () => ({
  useStartDiscussion: () => ({ fetching: false, startDiscussion: startMock }),
}));

const CHARGE = {
  id: 'charge-1',
  ownerId: BUSINESS_ID,
  additionalDocuments: [
    {
      id: 'document-1',
      documentType: DocumentType.Invoice,
      serialNumber: '1042',
      date: '2026-03-01',
    },
  ],
  transactions: [
    {
      id: 'transaction-1',
      eventDate: '2026-03-03',
      sourceDescription: 'Bank transfer',
      amount: { formatted: '-1,000.00 ₪' },
    },
  ],
};

type Answer = { charge?: unknown; fetching?: boolean; error?: unknown };

/** What the dialog's query returns; any other query (the members to mention) gets nothing. */
const answer = ({ charge, fetching = false, error }: Answer): void => {
  useQueryMock.mockImplementation(({ query }) => [
    {
      fetching,
      error,
      data: query === 'StartChargeDiscussionDialogQuery' && charge ? { charge } : undefined,
    },
    vi.fn(),
  ]);
};

const onClose = vi.fn<() => void>();
const onStarted = vi.fn<() => void>();
const changedElsewhere = vi.fn<() => void>();
let stopListening: () => void;
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  for (const mock of [useQueryMock, startMock, onClose, onStarted, changedElsewhere]) {
    mock.mockReset();
  }
  stopListening = onDiscussionsChanged(changedElsewhere);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  stopListening();
  act(() => root.unmount());
  container.remove();
});

const renderDialog = (chargeId: string | null): void =>
  act(() =>
    root.render(
      <MemoryRouter>
        <StartChargeDiscussionDialog chargeId={chargeId} onClose={onClose} onStarted={onStarted} />
      </MemoryRouter>,
    ),
  );

// The dialog is a portal: it is in the page, not in the container.
const dialog = (): HTMLElement | null => document.body.querySelector('[role="dialog"]');
const form = (): HTMLFormElement => dialog()!.querySelector('form')!;
const itemPicker = (): HTMLSelectElement =>
  dialog()!.querySelector<HTMLSelectElement>('[data-composer-item]')!;

describe('StartChargeDiscussionDialog', () => {
  it('shows nothing, and fetches nothing, while it is closed', () => {
    answer({ charge: CHARGE });
    renderDialog(null);

    expect(dialog()).toBeNull();
    expect(useQueryMock).not.toHaveBeenCalled();
  });

  it('fetches the charge when it opens, and offers the charge, its documents and its transactions', () => {
    answer({ charge: CHARGE });
    renderDialog('charge-1');

    const asked = useQueryMock.mock.calls
      .map(([options]) => options)
      .find(options => options.query === 'StartChargeDiscussionDialogQuery');
    expect(asked).toMatchObject({
      variables: { chargeId: 'charge-1' },
    });

    expect([...itemPicker().options].map(option => [option.value, option.textContent])).toEqual([
      ['charge', 'The charge'],
      ['document:document-1', 'Tax Invoice 1042 · 2026-03-01'],
      ['transaction:transaction-1', 'Transaction · 2026-03-03 · -1,000.00 ₪ · Bank transfer'],
    ]);
  });

  it('starts the discussion on the item picked, then closes and has the charge read again', async () => {
    answer({ charge: CHARGE });
    startMock.mockResolvedValue({ id: 'new-discussion' });
    renderDialog('charge-1');

    chooseOption(itemPicker(), 'document:document-1');
    writeText(form(), 'Is this the final invoice?');
    await submit(form());

    expect(startMock).toHaveBeenCalledWith({
      input: {
        item: { documentId: 'document-1' },
        kind: DiscussionKind.Note,
        content: 'Is this the final invoice?',
      },
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onStarted).toHaveBeenCalledTimes(1);
    // The header's count hears of it too.
    expect(changedElsewhere).toHaveBeenCalledTimes(1);
  });

  it('stays open when the discussion could not be started', async () => {
    answer({ charge: CHARGE });
    startMock.mockResolvedValue(null);
    renderDialog('charge-1');

    writeText(form(), 'Who paid this?');
    await submit(form());

    expect(startMock).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(onStarted).not.toHaveBeenCalled();
    expect(changedElsewhere).not.toHaveBeenCalled();
  });

  it('says so when the charge could not be loaded', () => {
    answer({ error: new Error('boom') });
    renderDialog('charge-1');

    expect(dialog()!.querySelector('[role="alert"]')?.textContent).toBe(
      'Could not load this charge.',
    );
    expect(dialog()!.querySelector('form')).toBeNull();
  });
});
