import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditCharge } from '../edit-charge.js';

const { setPriorPeriodYear, updateCharge } = vi.hoisted(() => ({
  setPriorPeriodYear: vi.fn<(variables: unknown) => Promise<unknown>>(),
  updateCharge: vi.fn<(variables: unknown) => Promise<unknown>>(),
}));

vi.mock('../../../../hooks/use-set-charge-prior-period-year.js', () => ({
  useSetChargePriorPeriodYear: () => ({
    fetching: false,
    setChargePriorPeriodYear: setPriorPeriodYear,
  }),
}));
vi.mock('../../../../hooks/use-update-charge.js', () => ({
  useUpdateCharge: () => ({ fetching: false, updateCharge }),
}));
vi.mock('../../../../hooks/use-get-tags.js', () => ({
  useGetTags: () => ({ fetching: false, selectableTags: [] }),
}));
vi.mock('../../../../hooks/use-get-business-trips.js', () => ({
  useGetBusinessTrips: () => ({ fetching: false, selectableBusinessTrips: [], refresh: vi.fn() }),
}));
vi.mock('../../../../providers/follow-ups.js', () => ({ useOfferSimilarCharges: () => vi.fn() }));
vi.mock('../../inputs/tax-category-select.js', () => ({ TaxCategorySelect: () => null }));
vi.mock('../../index.js', () => ({
  ChargeSpreadInput: () => null,
  InsertBusinessTripModal: () => null,
  MultiSelect: () => null,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Charge = ComponentProps<typeof EditCharge>['charge'];

const charge = {
  id: 'charge-1',
  __typename: 'CommonCharge',
  userDescription: 'Example rent',
  tags: [],
  yearsOfRelevance: null,
  priorPeriodYear: null,
} as unknown as Charge;

describe('EditCharge: prior-period adjustment', () => {
  let container: HTMLDivElement;
  let root: Root;
  const close = vi.fn();
  const onChange = vi.fn();

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    for (const mock of [close, onChange, setPriorPeriodYear, updateCharge]) {
      mock.mockReset();
    }
    setPriorPeriodYear.mockResolvedValue({ id: 'charge-1' });
    updateCharge.mockResolvedValue({ id: 'charge-1' });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (overrides: Partial<Charge> = {}) =>
    act(async () =>
      root.render(
        <EditCharge charge={{ ...charge, ...overrides }} close={close} onChange={onChange} />,
      ),
    );
  const type = (name: string, value: string) =>
    act(async () => {
      const input = container.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  const submit = () =>
    act(async () => {
      container
        .querySelector('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

  it('saves the year alone, without updating the charge', async () => {
    await render();
    await type('priorPeriodYear', '2024');
    await submit();
    expect(setPriorPeriodYear).toHaveBeenCalledWith({ chargeId: 'charge-1', belongsToYear: 2024 });
    expect(updateCharge).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
  });

  it('removes the mark when the year is cleared', async () => {
    await render({ priorPeriodYear: 2024 });
    await type('priorPeriodYear', '');
    await submit();
    expect(setPriorPeriodYear).toHaveBeenCalledWith({ chargeId: 'charge-1', belongsToYear: null });
  });

  it('leaves the mark alone when only another field changed, and keeps it out of the update', async () => {
    await render({ priorPeriodYear: 2024 });
    await type('userDescription', 'Example rent, December');
    await submit();
    expect(setPriorPeriodYear).not.toHaveBeenCalled();
    expect(updateCharge).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(updateCharge.mock.calls[0])).not.toContain('priorPeriodYear');
  });

  it('stays open and saves nothing else when the server refuses the year', async () => {
    setPriorPeriodYear.mockResolvedValue(undefined);
    await render();
    await type('priorPeriodYear', '2023');
    await type('userDescription', 'Example rent, December');
    await submit();
    expect(updateCharge).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });

  it('does not send what is not a year', async () => {
    await render();
    await type('priorPeriodYear', '24');
    await submit();
    expect(setPriorPeriodYear).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Enter a year, such as 2024');
  });
});
