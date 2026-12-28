import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DepreciationOpeningReclassificationDraft,
  openingEntryText,
} from '../depreciation-opening-reclassification-draft.js';

/* All accounts, categories and amounts are made up. */

const { useQueryMock } = vi.hoisted(() => ({ useQueryMock: vi.fn() }));

vi.mock('../../../../relay/section-query.js', () => ({
  useSectionQuery: (query: unknown, variables: unknown) => useQueryMock({ query, variables }),
}));

const money = (raw: number) => ({ raw, formatted: `₪ ${raw}` });
const general = { id: 'tc-general', name: 'Accumulated depreciation' };
const computers = { id: 'tc-computers', name: 'Accumulated depreciation - computers' };
const furniture = { id: 'tc-furniture', name: 'Accumulated depreciation - furniture' };

const draft = {
  id: 'owner:2025',
  date: '2025-01-01',
  groups: [
    {
      category: { id: 'category-computers', name: 'Computers', percentage: 33 },
      openingAccumulatedDepreciation: money(5940),
      accountBefore: general,
      accountFrom: computers,
    },
  ],
  lines: [
    {
      debitAccount: general,
      creditAccount: computers,
      amount: money(1040),
      openingAccumulatedDepreciation: money(5940),
      alreadyTransferred: money(4900),
    },
    {
      debitAccount: general,
      creditAccount: furniture,
      amount: money(0),
      openingAccumulatedDepreciation: money(1200),
      alreadyTransferred: money(1200),
    },
  ],
  balances: [
    {
      account: general,
      ledgerBalance: money(7500),
      assetBasedBalance: money(7140),
      difference: money(360),
    },
  ],
  postedTransfers: [
    {
      id: 'record-1',
      date: '2025-01-01',
      debitAccount: general,
      creditAccount: computers,
      amount: money(5000),
      description: 'Opening split',
    },
  ],
};

let container: HTMLDivElement;
let root: Root;

function render(data: unknown, state: { fetching?: boolean; error?: { message: string } } = {}) {
  useQueryMock.mockReturnValue([{ data, fetching: false, error: undefined, ...state }, vi.fn()]);
  act(() => {
    root.render(<DepreciationOpeningReclassificationDraft year={2025} />);
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

describe('openingEntryText', () => {
  it('gives the lines still to post, tab-separated, without the ones already moved', () => {
    expect(openingEntryText(draft)).toBe(
      '2025-01-01\tAccumulated depreciation\tAccumulated depreciation - computers\t1040',
    );
  });
});

describe('DepreciationOpeningReclassificationDraft', () => {
  it('asks for the draft of its year', () => {
    render({ depreciationOpeningReclassificationDraft: draft });

    expect(useQueryMock.mock.calls[0][0].variables).toEqual({ year: 2025 });
  });

  it('shows each line with what the records give, what was moved and what is left', () => {
    render({ depreciationOpeningReclassificationDraft: draft });

    const rows = [...container.querySelectorAll('table')[0].querySelectorAll('tbody tr')].map(
      row => [...row.querySelectorAll('td')].map(cell => cell.textContent),
    );
    expect(rows).toEqual([
      [general.name, computers.name, '₪ 5940', '₪ 4900', '₪ 1040'],
      [general.name, furniture.name, '₪ 1200', '₪ 1200', '₪ 0'],
    ]);
  });

  it('names the entries already posted and the difference the records do not explain', () => {
    render({ depreciationOpeningReclassificationDraft: draft });

    expect(container.textContent).toContain(
      `2025-01-01: ₪ 5000 from ${general.name} to ${computers.name} (Opening split)`,
    );
    expect(container.textContent).toContain(
      `${general.name}: ledger ₪ 7500, asset records ₪ 7140, difference ₪ 360`,
    );
  });

  it('copies the lines still to post', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue();
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    render({ depreciationOpeningReclassificationDraft: draft });

    const button = [...container.querySelectorAll('button')].find(
      candidate => candidate.textContent === 'Copy the lines',
    );
    await act(async () => button?.click());

    expect(writeText).toHaveBeenCalledWith(openingEntryText(draft));
    vi.unstubAllGlobals();
  });

  it('says there is nothing to move, with no copy, when no category changes account', () => {
    render({
      depreciationOpeningReclassificationDraft: {
        ...draft,
        lines: [],
        postedTransfers: [],
        balances: [],
      },
    });

    expect(container.textContent).toContain('there is nothing to move');
    expect(container.querySelector('button')?.disabled).toBe(true);
  });

  it('shows the error when the draft fails to load', () => {
    render(undefined, { error: { message: 'made-up failure' } });

    expect(container.textContent).toContain('Failed to load the opening entry draft');
    expect(container.textContent).toContain('made-up failure');
  });
});
