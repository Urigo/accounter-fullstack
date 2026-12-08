import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ROUTES } from '../../../../router/routes.js';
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

function leaf(data: Partial<CustomData> = {}): FlatNode<CustomData> {
  return {
    id: 'entity-1',
    parent: 'report',
    text: 'Acme Ltd',
    droppable: false,
    data: { nodeType: 'financial-entity', isOpen: false, value: 120, ...data },
  };
}

function renderLeaf(node: FlatNode<CustomData>, isGhost = false): void {
  act(() =>
    root.render(
      <TreeNodeRow
        node={node}
        depth={0}
        treeId="report"
        nodeStats={buildNodeStats([node])}
        editMode={false}
        onToggleExpand={() => {}}
        annotations={
          isGhost
            ? { diff: { changes: [{ kind: 'removed', previousValue: 120 }], subtreeDelta: 0, isGhost: true } }
            : {}
        }
      />,
    ),
  );
}

function nameLink(): HTMLAnchorElement | null {
  return container.querySelector('a');
}

describe('leaf entity name', () => {
  it("links a business to its page, in a new tab", () => {
    renderLeaf(leaf({ entityTypename: 'LtdFinancialEntity' }));
    const link = nameLink();
    expect(link?.textContent).toBe('Acme Ltd');
    expect(link?.getAttribute('href')).toBe(ROUTES.BUSINESSES.DETAIL('entity-1'));
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(link?.getAttribute('rel')).toBe('noreferrer');
  });

  it("links a tax category to the tax category's page", () => {
    renderLeaf(leaf({ entityTypename: 'TaxCategory' }));
    expect(nameLink()?.getAttribute('href')).toBe(ROUTES.TAX_CATEGORIES.DETAIL('entity-1'));
  });

  it('falls back to the business page when the type is unknown', () => {
    renderLeaf(leaf());
    expect(nameLink()?.getAttribute('href')).toBe(ROUTES.BUSINESSES.DETAIL('entity-1'));
  });

  it('is plain text on a ghost row, which is a record and not a live entity', () => {
    renderLeaf(leaf({ entityTypename: 'LtdFinancialEntity' }), true);
    expect(nameLink()).toBeNull();
    expect(container.textContent).toContain('Acme Ltd');
  });
});
