import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatIrsCode } from '../../../../helpers/irs-codes.js';
import type { CodeDisplay } from '../code-slot.js';
import {
  useEntityCodeLayer,
  useSortCodesLayer,
  type EntityCodeSource,
} from '../hooks/use-entity-code-layers.js';
import { TreePanel, type EntityCodeLayer } from '../tree-panel.js';
import type { ReportDiff } from '../utils/diff.js';
import { buildBranchCodes, isEntityCodeEditable } from '../utils/entity-codes.js';
import type { CustomData, FlatNode } from '../utils/types.js';
import { createRouterRoot } from '../test-utils/router-root.js';

const updateBusiness = vi.fn<(variables: unknown) => Promise<unknown>>();
const updateTaxCategory = vi.fn<(variables: unknown) => Promise<unknown>>();

vi.mock('../../../../hooks/use-update-business.js', () => ({
  useUpdateBusiness: () => ({ fetching: false, updateBusiness }),
}));
vi.mock('../../../../hooks/use-update-tax-category.js', () => ({
  useUpdateTaxCategory: () => ({ fetching: false, updateTaxCategory }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function leaf(
  id: string,
  parent: string,
  extra: Partial<CustomData> = {},
): FlatNode<CustomData> {
  return {
    id,
    parent,
    text: `Entity ${id}`,
    droppable: false,
    data: {
      nodeType: 'financial-entity',
      isOpen: false,
      value: 10,
      entityTypename: 'LtdFinancialEntity',
      ...extra,
    },
  };
}

function branch(id: string, parent: string): FlatNode<CustomData> {
  return {
    id,
    parent,
    text: `Branch ${id}`,
    droppable: true,
    data: { nodeType: 'synthetic-branch', isOpen: true },
  };
}

const IRS_DISPLAY: CodeDisplay = {
  noun: 'IRS code',
  plural: 'IRS codes',
  format: formatIrsCode,
  options: [
    { value: '6100', label: formatIrsCode(6100) },
    { value: '7110', label: formatIrsCode(7110) },
  ],
};

const SORT_DISPLAY: CodeDisplay = {
  noun: 'sort code',
  plural: 'sort codes',
  format: key => `Sort ${key} (${key})`,
  options: [
    { value: '100', label: 'Sort 100 (100)' },
    { value: '200', label: 'Sort 200 (200)' },
  ],
};

describe('isEntityCodeEditable', () => {
  it('allows businesses and tax categories, and nothing else', () => {
    expect(isEntityCodeEditable('LtdFinancialEntity')).toBe(true);
    expect(isEntityCodeEditable('TaxCategory')).toBe(true);
    expect(isEntityCodeEditable('PersonalFinancialEntity')).toBe(false);
    expect(isEntityCodeEditable(undefined)).toBe(false);
  });
});

describe('buildBranchCodes', () => {
  // report
  // ├─ A
  // │  ├─ a1  6100
  // │  ├─ a2  6100
  // │  └─ B
  // │     ├─ b1  7110
  // │     └─ b2  (none)
  // ├─ C
  // │  ├─ c1  (hidden)
  // │  └─ c2  (no figures)
  // └─ D     (empty)
  const nodes = [
    branch('A', 'report'),
    leaf('a1', 'A'),
    leaf('a2', 'A'),
    branch('B', 'A'),
    leaf('b1', 'B'),
    leaf('b2', 'B'),
    branch('C', 'report'),
    leaf('c1', 'C', { isHidden: true }),
    leaf('c2', 'C'),
    branch('D', 'report'),
  ];
  const codes = new Map<string, number | null>([
    ['a1', 6100],
    ['a2', 6100],
    ['b1', 7110],
    ['b2', null],
    ['c1', 1000],
  ]);

  const result = buildBranchCodes(nodes, codes);

  it('collects the distinct codes under a branch, sorted, and counts leaves without one', () => {
    expect(result.get('B')).toEqual({ codes: [7110], missing: 1 });
    expect(result.get('A')).toEqual({ codes: [6100, 7110], missing: 1 });
  });

  it('skips hidden leaves and leaves the report has no figures for', () => {
    expect(result.get('C')).toEqual({ codes: [], missing: 0 });
  });

  it('gives every branch an entry, and no leaf one', () => {
    expect(result.get('D')).toEqual({ codes: [], missing: 0 });
    expect(result.has('a1')).toBe(false);
  });
});

describe('TreePanel code layers', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRouterRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = '';
  });

  const noop = (): void => {};

  const tree = [
    branch('A', 'report'),
    leaf('biz', 'A'),
    leaf('tax', 'A', { entityTypename: 'TaxCategory' }),
    leaf('person', 'A', { entityTypename: 'PersonalFinancialEntity' }),
  ];

  const irsCodes = new Map<string, number | null>([
    ['biz', 6100],
    ['tax', null],
    ['person', 7110],
  ]);

  const sortCodes = new Map<string, number | null>([
    ['biz', 100],
    ['tax', 100],
    ['person', 100],
  ]);

  function render(
    layers: { irs?: EntityCodeLayer | null; sort?: EntityCodeLayer | null },
    diff: ReportDiff | null = null,
  ): void {
    act(() =>
      root.render(
        <TreePanel
          treeId="report"
          title="Report"
          nodes={tree}
          editMode={false}
          emptyMessage="empty"
          onAddBranch={noop}
          onToggleExpand={noop}
          diff={diff}
          irsCodes={layers.irs ?? null}
          sortCodes={layers.sort ?? null}
        />,
      ),
    );
  }

  function slotOf(nodeId: string, slot = 'irs-code'): Element | null {
    return container.querySelector(`[data-node-id="${nodeId}"] [data-row-slot="${slot}"]`);
  }

  function layer(overrides: Partial<EntityCodeLayer> = {}): EntityCodeLayer {
    return {
      codes: irsCodes,
      display: IRS_DISPLAY,
      onChangeFor: node =>
        isEntityCodeEditable(node.data.entityTypename)
          ? vi.fn<(code: number) => void>()
          : undefined,
      savingIds: new Set(),
      ...overrides,
    };
  }

  const sortLayer = (): EntityCodeLayer => layer({ codes: sortCodes, display: SORT_DISPLAY });

  it('renders no code slot while the layers are off', () => {
    render({});
    expect(container.querySelector('[data-row-slot="irs-code"]')).toBeNull();
    expect(container.querySelector('[data-row-slot="sort-code"]')).toBeNull();
  });

  it('gives every row a slot while a layer is on', () => {
    render({ irs: layer() });
    for (const id of ['A', 'biz', 'tax', 'person']) {
      expect(slotOf(id), id).not.toBeNull();
    }
    expect(container.querySelector('[data-row-slot="sort-code"]')).toBeNull();
  });

  it('shows an editable leaf as a picker with its code, and one without a code as a prompt', () => {
    render({ irs: layer() });
    expect(slotOf('biz')?.querySelector('button')?.textContent).toBe(formatIrsCode(6100));
    expect(slotOf('tax')?.querySelector('button')?.textContent).toBe('Set IRS code');
  });

  it('shows a read-only leaf as text', () => {
    render({ irs: layer() });
    const slot = slotOf('person');
    expect(slot?.querySelector('button')).toBeNull();
    expect(slot?.textContent).toBe(formatIrsCode(7110));
  });

  it('disables the picker while its code is being saved', () => {
    render({ irs: layer({ savingIds: new Set(['biz']) }) });
    expect(slotOf('biz')?.querySelector('button')?.disabled).toBe(true);
    expect(slotOf('tax')?.querySelector('button')?.disabled).toBe(false);
  });

  it('summarises a branch that mixes codes and has leaves without one', () => {
    render({ irs: layer() });
    expect(slotOf('A')?.textContent).toBe('2 IRS codes · 1 missing');
  });

  it('shows the one code of a uniform branch', () => {
    render({ irs: layer({ codes: new Map([...irsCodes, ['tax', 6100], ['person', 6100]]) }) });
    expect(slotOf('A')?.textContent).toBe(formatIrsCode(6100));
  });

  it('keeps an empty slot on a ghost row', () => {
    const ghost = leaf('gone', 'A');
    render(
      { irs: layer() },
      {
        byNodeId: new Map([['gone', [{ kind: 'removed', previousValue: 10 }]]]),
        subtreeDelta: new Map(),
        ghosts: [ghost],
      },
    );
    const slot = slotOf('gone');
    expect(slot).not.toBeNull();
    expect(slot?.textContent).toBe('');
  });

  it('shows the sort code column before the IRS code column', () => {
    render({ irs: layer(), sort: sortLayer() });
    const slots = [...container.querySelectorAll('[data-node-id="biz"] [data-row-slot]')].map(
      slot => slot.getAttribute('data-row-slot'),
    );
    expect(slots.slice(-2)).toEqual(['sort-code', 'irs-code']);
    expect(slotOf('biz', 'sort-code')?.querySelector('button')?.textContent).toBe('Sort 100 (100)');
    expect(slotOf('person', 'sort-code')?.textContent).toBe('Sort 100 (100)');
    expect(slotOf('A', 'sort-code')?.textContent).toBe('Sort 100 (100)');
  });

  it('names a branch of mixed sort codes in sort-code terms', () => {
    render({
      sort: layer({
        codes: new Map([...sortCodes, ['tax', 200], ['person', null]]),
        display: SORT_DISPLAY,
      }),
    });
    expect(slotOf('A', 'sort-code')?.textContent).toBe('2 sort codes · 1 missing');
  });
});

describe('code layer hooks', () => {
  let container: HTMLDivElement;
  let root: Root;
  let latest: EntityCodeLayer | null = null;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    latest = null;
    updateBusiness.mockReset();
    updateTaxCategory.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const sums = (irsCode: number | null, sortKey: number | null): EntityCodeSource[] => [
    { business: { id: 'biz', irsCode, sortCode: sortKey === null ? null : { key: sortKey } } },
  ];

  const readIrs = (sum: EntityCodeSource): number | null => sum.business.irsCode ?? null;

  const bizNode = leaf('biz', 'report');
  const taxNode = leaf('biz', 'report', { entityTypename: 'TaxCategory' });

  describe('useEntityCodeLayer', () => {
    function Harness(props: {
      enabled?: boolean;
      businessSums: EntityCodeSource[];
      save: (id: string, typename: string, code: number) => Promise<boolean>;
    }): ReactElement | null {
      latest = useEntityCodeLayer({
        enabled: props.enabled ?? true,
        businessSums: props.businessSums,
        read: readIrs,
        display: IRS_DISPLAY,
        save: props.save,
      });
      return null;
    }

    it('is null while off', () => {
      act(() => root.render(<Harness enabled={false} businessSums={sums(6100, 100)} save={vi.fn()} />));
      expect(latest).toBeNull();
    });

    it('reads each entity’s code from the figures', () => {
      act(() => root.render(<Harness businessSums={sums(6100, 100)} save={vi.fn()} />));
      expect(latest?.codes.get('biz')).toBe(6100);
    });

    it('offers no change for an entity it cannot update', () => {
      act(() => root.render(<Harness businessSums={sums(6100, 100)} save={vi.fn()} />));
      expect(
        latest?.onChangeFor(leaf('biz', 'report', { entityTypename: 'PersonalFinancialEntity' })),
      ).toBeUndefined();
    });

    it('shows a saved code at once, and marks the row as saving meanwhile', async () => {
      let finish!: (saved: boolean) => void;
      const save = vi.fn(() => new Promise<boolean>(resolve => (finish = resolve)));
      const figures = sums(6100, 100);
      act(() => root.render(<Harness businessSums={figures} save={save} />));

      act(() => latest?.onChangeFor(bizNode)?.(7110));
      expect(save).toHaveBeenCalledWith('biz', 'LtdFinancialEntity', 7110);
      expect(latest?.savingIds.has('biz')).toBe(true);

      await act(async () => finish(true));
      expect(latest?.savingIds.has('biz')).toBe(false);
      expect(latest?.codes.get('biz')).toBe(7110);
    });

    it('keeps the old code when the save fails', async () => {
      const save = vi.fn(async () => false);
      act(() => root.render(<Harness businessSums={sums(6100, 100)} save={save} />));
      await act(async () => latest?.onChangeFor(bizNode)?.(7110));
      expect(latest?.codes.get('biz')).toBe(6100);
      expect(latest?.savingIds.size).toBe(0);
    });

    it('drops a saved code once fresh figures arrive', async () => {
      const save = vi.fn(async () => true);
      act(() => root.render(<Harness businessSums={sums(6100, 100)} save={save} />));
      await act(async () => latest?.onChangeFor(bizNode)?.(7110));
      expect(latest?.codes.get('biz')).toBe(7110);

      act(() => root.render(<Harness businessSums={sums(5000, 100)} save={save} />));
      expect(latest?.codes.get('biz')).toBe(5000);
    });
  });

  describe('useSortCodesLayer', () => {
    const SORT_CODES = [
      { key: 200, name: 'Expenses' },
      { key: 100, name: 'Revenue' },
    ];

    function Harness({ onSaved }: { onSaved: () => void }): ReactElement | null {
      latest = useSortCodesLayer({
        enabled: true,
        businessSums: sums(6100, 100),
        ownerId: 'owner-1',
        sortCodes: SORT_CODES,
        onSaved,
      });
      return null;
    }

    it('reads the sort code key and offers the owner’s sort codes by key', () => {
      act(() => root.render(<Harness onSaved={vi.fn()} />));
      expect(latest?.codes.get('biz')).toBe(100);
      expect(latest?.display.options.map(option => option.label)).toEqual([
        'Revenue (100)',
        'Expenses (200)',
      ]);
      expect(latest?.display.format(999)).toBe('Unknown (999)');
    });

    it('saves a business’s sort code through updateBusiness, then refreshes the figures', async () => {
      updateBusiness.mockResolvedValue({ id: 'biz' });
      const onSaved = vi.fn();
      act(() => root.render(<Harness onSaved={onSaved} />));
      await act(async () => latest?.onChangeFor(bizNode)?.(200));
      expect(updateBusiness).toHaveBeenCalledWith({
        businessId: 'biz',
        ownerId: 'owner-1',
        fields: { sortCode: 200 },
      });
      expect(onSaved).toHaveBeenCalledOnce();
    });

    it('saves a tax category’s sort code through updateTaxCategory', async () => {
      updateTaxCategory.mockResolvedValue({ id: 'biz' });
      act(() => root.render(<Harness onSaved={vi.fn()} />));
      await act(async () => latest?.onChangeFor(taxNode)?.(200));
      expect(updateTaxCategory).toHaveBeenCalledWith({
        taxCategoryId: 'biz',
        fields: { sortCode: 200 },
      });
      expect(updateBusiness).not.toHaveBeenCalled();
    });

    it('does not refresh the figures when the save fails', async () => {
      updateBusiness.mockResolvedValue(undefined);
      const onSaved = vi.fn();
      act(() => root.render(<Harness onSaved={onSaved} />));
      await act(async () => latest?.onChangeFor(bizNode)?.(200));
      expect(onSaved).not.toHaveBeenCalled();
      expect(latest?.codes.get('biz')).toBe(100);
    });
  });
});
