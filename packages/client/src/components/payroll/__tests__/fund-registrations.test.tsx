import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FundRegistrationsCard_funds$data } from '../../../relay/__generated__/FundRegistrationsCard_funds.graphql.js';
import { fragmentKey } from '../../../relay/testing.js';
import { useMutation } from '../../../relay/use-mutation.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { FundRegistrationsCard } from '../pensions/fund-registrations-card.js';

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));
vi.mock('../../../relay/use-mutation.js', () => ({ useMutation: vi.fn() }));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), loading: vi.fn(), dismiss: vi.fn() },
}));

type Funds = FundRegistrationsCard_funds$data;

/* All names and numbers below are made up. */
const FUNDS = [
  {
    __typename: 'TrainingFund',
    id: 'training',
    name: 'Example Training Fund',
    authorityCode: '1234',
    managingCompanyNumber: '510000029',
  },
  {
    __typename: 'PensionFund',
    id: 'pension',
    name: 'Example Pension Fund',
    authorityCode: null,
    managingCompanyNumber: null,
  },
] as unknown as Funds;

const save = vi.fn(async (_variables: unknown, _config?: unknown) => ({
  data: { updateFundRegistration: { id: 'pension' } },
}));

beforeEach(() => {
  save.mockClear();
  vi.mocked(useMutation).mockReturnValue([{ fetching: false }, save] as never);
});

const render = (canEdit: boolean): HTMLElement =>
  renderWithRouter(<FundRegistrationsCard funds={fragmentKey(FUNDS)} canEdit={canEdit} />)
    .container;

function type(selector: string, value: string): void {
  const input = document.querySelector<HTMLInputElement>(selector)!;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const saveButton = (): HTMLButtonElement =>
  [...document.querySelectorAll('button')].find(button => button.textContent === 'Save')!;

describe('Fund numbers', () => {
  it('lists the funds and marks the numbers that are missing', () => {
    const rows = [...render(true).querySelectorAll('[data-testid="fund-registration"]')].map(
      row => row.textContent,
    );
    expect(rows).toEqual([
      'Example Pension FundPensionMissingMissing',
      'Example Training FundTraining fund1234510000029',
    ]);
  });

  it('gives only the owner a way to change them', () => {
    expect(render(false).querySelector('button')).toBeNull();
  });

  it('saves the numbers without the spaces and dashes of a report', async () => {
    const container = render(true);
    act(() =>
      container.querySelector<HTMLButtonElement>('[aria-label="Edit Example Pension Fund"]')!.click(),
    );
    expect(saveButton().disabled).toBe(true);
    type('#fund-authority-code', ' 0512 ');
    type('#fund-company-number', '51-0000');
    expect(document.body.textContent).toContain('9 digits');
    expect(saveButton().disabled).toBe(true);
    type('#fund-company-number', '51-000001-1');
    await act(async () => saveButton().click());
    expect(save.mock.calls[0][0]).toEqual({
      fundId: 'pension',
      input: { authorityCode: '0512', managingCompanyNumber: '510000011' },
    });
    expect(document.querySelector('#fund-authority-code')).toBeNull();
  });
});
