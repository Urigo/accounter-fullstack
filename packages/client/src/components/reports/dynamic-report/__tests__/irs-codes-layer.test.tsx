import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatIrsCode } from '../../../../helpers/irs-codes.js';
import { TreePanel, type IrsCodesLayer } from '../tree-panel.js';
import type { ReportDiff } from '../utils/diff.js';
import { buildBranchIrsCodes, isIrsCodeEditable } from '../utils/irs-codes.js';
import type { CustomData, FlatNode } from '../utils/types.js';
import { createRouterRoot } from '../test-utils/router-root.js';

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

describe('isIrsCodeEditable', () => {
  it('allows businesses and tax categories, and nothing else', () => {
    expect(isIrsCodeEditable('LtdFinancialEntity')).toBe(true);
    expect(isIrsCodeEditable('TaxCategory')).toBe(true);
    expect(isIrsCodeEditable('PersonalFinancialEntity')).toBe(false);
    expect(isIrsCodeEditable(undefined)).toBe(false);
  });
});

describe('buildBranchIrsCodes', () => {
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

  const result = buildBranchIrsCodes(nodes, codes);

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

describe('TreePanel IRS codes layer', () => {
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

  const layerCodes = new Map<string, number | null>([
    ['biz', 6100],
    ['tax', null],
    ['person', 7110],
  ]);

  function render(irsCodes: IrsCodesLayer | null, diff: ReportDiff | null = null): void {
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
          irsCodes={irsCodes}
        />,
      ),
    );
  }

  function slotOf(nodeId: string): Element | null {
    return container.querySelector(`[data-node-id="${nodeId}"] [data-row-slot="irs-code"]`);
  }

  function layer(overrides: Partial<IrsCodesLayer> = {}): IrsCodesLayer {
    return {
      codes: layerCodes,
      onChangeFor: node =>
        isIrsCodeEditable(node.data.entityTypename) ? vi.fn<(code: number) => void>() : undefined,
      savingIds: new Set(),
      ...overrides,
    };
  }

  it('renders no IRS code slot while the layer is off', () => {
    render(null);
    expect(container.querySelector('[data-row-slot="irs-code"]')).toBeNull();
  });

  it('gives every row a slot while the layer is on', () => {
    render(layer());
    for (const id of ['A', 'biz', 'tax', 'person']) {
      expect(slotOf(id), id).not.toBeNull();
    }
  });

  it('shows an editable leaf as a picker with its code, and one without a code as a prompt', () => {
    render(layer());
    expect(slotOf('biz')?.querySelector('button')?.textContent).toBe(formatIrsCode(6100));
    expect(slotOf('tax')?.querySelector('button')?.textContent).toBe('Set IRS code');
  });

  it('shows a read-only leaf as text', () => {
    render(layer());
    const slot = slotOf('person');
    expect(slot?.querySelector('button')).toBeNull();
    expect(slot?.textContent).toBe(formatIrsCode(7110));
  });

  it('disables the picker while its code is being saved', () => {
    render(layer({ savingIds: new Set(['biz']) }));
    expect(slotOf('biz')?.querySelector('button')?.disabled).toBe(true);
    expect(slotOf('tax')?.querySelector('button')?.disabled).toBe(false);
  });

  it('summarises a branch that mixes codes and has leaves without one', () => {
    render(layer());
    expect(slotOf('A')?.textContent).toBe('2 IRS codes · 1 missing');
  });

  it('shows the one code of a uniform branch', () => {
    render(layer({ codes: new Map([...layerCodes, ['tax', 6100], ['person', 6100]]) }));
    expect(slotOf('A')?.textContent).toBe(formatIrsCode(6100));
  });

  it('keeps an empty slot on a ghost row', () => {
    const ghost = leaf('gone', 'A');
    render(layer(), {
      byNodeId: new Map([['gone', [{ kind: 'removed', previousValue: 10 }]]]),
      subtreeDelta: new Map(),
      ghosts: [ghost],
    });
    const slot = slotOf('gone');
    expect(slot).not.toBeNull();
    expect(slot?.textContent).toBe('');
  });
});
