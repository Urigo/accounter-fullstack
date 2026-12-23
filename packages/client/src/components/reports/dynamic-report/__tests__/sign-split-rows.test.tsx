import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TreeNodeRow } from '../tree-node.js';
import { createRouterRoot } from '../test-utils/router-root.js';
import { buildNodeStats, type CustomData, type FlatNode } from '../utils/types.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

function render(
  node: FlatNode<CustomData>,
  props: {
    editMode?: boolean;
    onEditOppositeSide?: (nodeId: string) => void;
    oppositeSideTargetText?: string;
  } = {},
): void {
  act(() =>
    root.render(
      <TreeNodeRow
        node={node}
        depth={0}
        treeId="report"
        nodeStats={buildNodeStats([node])}
        editMode={props.editMode ?? false}
        onToggleExpand={() => {}}
        onEditOppositeSide={props.onEditOppositeSide}
        oppositeSideTargetText={props.oppositeSideTargetText}
      />,
    ),
  );
}

function suppliers(data: Partial<CustomData> = {}): FlatNode<CustomData> {
  return {
    id: 'suppliers',
    parent: 'report',
    text: 'Suppliers',
    droppable: true,
    data: { nodeType: 'sort-code-branch', isOpen: false, sortCode: 921, ...data },
  };
}

describe('a branch splitting its accounts by side', () => {
  it('names the side and the branch its accounts are shown under', () => {
    render(suppliers({ oppositeSide: { side: 'debit', branchId: 'advances' } }), {
      oppositeSideTargetText: 'Advances to suppliers',
    });
    expect(container.querySelector('[data-testid="opposite-side-rule"]')?.textContent).toBe(
      'Debit balances: Advances to suppliers',
    );
  });

  it('says nothing without a rule', () => {
    render(suppliers());
    expect(container.querySelector('[data-testid="opposite-side-rule"]')).toBeNull();
  });

  it('offers the rule on a sort-code branch in edit mode', () => {
    render(suppliers(), { editMode: true });
    const withoutAction = container.querySelectorAll('button').length;
    render(suppliers(), { editMode: true, onEditOppositeSide: () => {} });
    expect(container.querySelectorAll('button').length).toBe(withoutAction + 1);
  });
});

describe('an account shown apart from where it is placed', () => {
  const leaf = (data: Partial<CustomData> = {}): FlatNode<CustomData> => ({
    id: 'supplier-1',
    parent: 'advances',
    text: 'Paid Ahead Ltd',
    droppable: false,
    data: { nodeType: 'financial-entity', isOpen: false, value: 200, ...data },
  });

  it('names the branch it is placed under', () => {
    render(
      leaf({ shownFrom: { branchId: 'suppliers', branchText: 'Suppliers', side: 'debit' } }),
    );
    expect(container.querySelector('[data-testid="shown-from"]')?.textContent).toBe(
      'Placed under Suppliers',
    );
  });

  it('is unmarked when it is shown where it is placed', () => {
    render(leaf());
    expect(container.querySelector('[data-testid="shown-from"]')).toBeNull();
  });
});
