import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fragmentKey } from '../../../relay/testing.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { readContractsFilter } from '../../contracts/contracts-model.js';
import { ContractRemindersMenu } from '../contract-reminders.js';

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 2) });
});
afterEach(() => {
  vi.useRealTimers();
});

/** In the middle of its term, with nothing wrong, but for `fields`. */
const contract = (name: string, fields: object = {}) => ({
  id: name,
  isActive: true,
  client: { id: name, originalBusiness: { id: name, name } },
  product: 'HIVE',
  startDate: '2026-07-01',
  endDate: '2027-06-30',
  amount: { raw: 100 },
  issueBlocker: null,
  ...fields,
});

const show = (...contracts: object[]) =>
  renderWithRouter(<ContractRemindersMenu contracts={fragmentKey(contracts)} />).container;

/** Opens the menu from the keyboard, and returns what each line says. */
function open(container: HTMLElement): HTMLAnchorElement[] {
  const button = container.querySelector('button')!;
  act(() => button.focus());
  act(() => {
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  return [...document.querySelectorAll<HTMLAnchorElement>('[role="menuitem"]')];
}

it('says how many contracts need attention, and lists them with why, the first to end on top', () => {
  const container = show(
    contract('Fine'),
    contract('No plan', { issueBlocker: 'MISSING_PLAN' }),
    contract('Ending', { endDate: '2027-01-31' }),
    contract('Ended', { endDate: '2026-11-30', amount: { raw: 0 } }),
    contract('Retired', { endDate: '2020-01-01', isActive: false }),
  );
  expect(container.querySelector('button')!.getAttribute('aria-label')).toBe(
    '3 contracts need attention',
  );

  const lines = open(container);
  expect(lines.map(line => [...line.querySelectorAll('span')].map(span => span.textContent))).toEqual(
    [
      // Who and why together, each of the two on its own, and how far its end is
      ['EndedPast its end · No amount', 'Ended', 'Past its end · No amount', 'Ended 33 days ago'],
      ['EndingRenew soon', 'Ending', 'Renew soon', '29 days left'],
      ["No planCan't be billed", 'No plan', "Can't be billed", '179 days left'],
      [],
    ],
  );
  expect(lines[2].title).toBe('No plan is set, so no document can be issued');
});

it('says when the next contract is already there, so that only retiring this one is left', () => {
  const client = { id: 'client', originalBusiness: { id: 'client', name: 'Client' } };
  const [line] = open(
    show(
      contract('old', { client, endDate: '2026-12-31' }),
      contract('new', { client, startDate: '2027-01-01', endDate: '2027-12-31' }),
    ),
  );
  expect(line.textContent).toBe('ClientPast its end · RenewedEnded 2 days ago');
});

it('leads to what needs attention on the Contracts page: of that client, or all of it', () => {
  const lines = open(show(contract('Ben & Jerry + Co', { endDate: '2026-12-31' })));
  const filters = lines.map(line => {
    const { pathname, search } = new URL(line.href);
    expect(pathname).toBe('/businesses/contracts');
    const { view, search: client } = readContractsFilter(new URLSearchParams(search));
    return { view, client };
  });
  expect(filters).toEqual([
    { view: 'attention', client: 'Ben & Jerry + Co' },
    { view: 'attention', client: '' },
  ]);
});

it('is not there when no contract needs attention', () => {
  expect(show(contract('Fine')).textContent).toBe('');
  expect(show().textContent).toBe('');
});
