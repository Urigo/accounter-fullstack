import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight } from 'lucide-react';
import { dropTargetForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import { cn } from '@/lib/utils.js';
import { t } from '../../../i18n/index.js';
import { Button } from '../../ui/button.js';
import { Input } from '../../ui/input.js';
import { Label } from '../../ui/label.js';
import { Switch } from '../../ui/switch.js';
import { EntityRow } from './entity-row.js';
import { countUnderNodes, visibleNodeIds } from './utils/placement.js';
import { nextSelection } from './utils/selection.js';
import { nestUnderSortCodes } from './utils/sort-code-branches.js';
import {
  isClassificationDragData,
  isEditableEntity,
  type ClassificationDropData,
  type ClassificationEntity,
  type ClassificationNode,
  type ClassificationTab,
  type EntityPlacement,
} from './utils/types.js';

/** A branch under the pointer while dragging opens after this long. */
const AUTO_EXPAND_MS = 600;
const INDENT_PX = 20;
/** At most this many entities render under one node; a button shows the next page. */
const ENTITY_PAGE_SIZE = 100;

type TreeRow =
  | { type: 'node'; node: ClassificationNode; depth: number; hasChildren: boolean }
  | {
      type: 'entity';
      entity: ClassificationEntity;
      depth: number;
      /** Set on a sort code that entities inherit from: how many, and whether they show. */
      branch?: { count: number; expanded: boolean };
      /** The row sits under the sort code it inherits its IRS code from. */
      nested?: boolean;
    }
  | { type: 'more'; nodeId: string; remaining: number; depth: number };

type NodeRowProps = {
  node: ClassificationNode;
  depth: number;
  count: number;
  hasChildren: boolean;
  expanded: boolean;
  isDragging: boolean;
  onToggle: (nodeId: string) => void;
  onExpand: (nodeId: string) => void;
};

const NodeRow = memo(function NodeRow({
  node,
  depth,
  count,
  hasChildren,
  expanded,
  isDragging,
  onToggle,
  onExpand,
}: NodeRowProps): ReactElement {
  const rowRef = useRef<HTMLDivElement>(null);
  const [isOver, setIsOver] = useState(false);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { assignCode } = node;

  const clearTimer = (): void => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = null;
  };

  // Only a node with an assignable code takes a drop.
  useEffect(() => {
    const el = rowRef.current;
    if (!el || assignCode === undefined) return undefined;
    return dropTargetForElements({
      element: el,
      canDrop: ({ source }) => isClassificationDragData(source.data),
      getData: (): ClassificationDropData => ({
        type: 'classification-node',
        nodeId: node.id,
        assignCode,
      }),
      onDragEnter: () => setIsOver(true),
      onDragLeave: () => setIsOver(false),
      onDrop: () => setIsOver(false),
    });
  }, [assignCode, node.id]);

  // Nothing is pending once the drag is over, however it ended.
  useEffect(() => {
    if (!isDragging) clearTimer();
    return clearTimer;
  }, [isDragging]);

  const canExpandOnHover = isDragging && hasChildren && !expanded;
  const isInvalid = node.kind === 'invalid';

  return (
    <div
      ref={rowRef}
      data-node-id={node.id}
      onDragOver={
        canExpandOnHover
          ? () => {
              hoverTimer.current ??= setTimeout(() => {
                hoverTimer.current = null;
                onExpand(node.id);
              }, AUTO_EXPAND_MS);
            }
          : undefined
      }
      onDragLeave={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) clearTimer();
      }}
      className={cn(
        'flex h-9 items-center gap-1 border-b border-border/50 pe-2 text-sm hover:bg-muted/50',
        node.kind === 'section' && 'bg-muted/40 font-semibold',
        assignCode !== undefined &&
          isDragging &&
          'bg-accent/10 outline-dashed outline-1 -outline-offset-2 outline-hc-accent-line/40',
        isOver && 'bg-accent outline-solid outline-2 -outline-offset-2 outline-hc-accent-line',
        isInvalid && 'text-amber-700',
      )}
      style={{ paddingInlineStart: `${depth * INDENT_PX + 8}px` }}
    >
      {hasChildren ? (
        <button
          type="button"
          className="p-0.5 text-muted-foreground hover:text-foreground"
          aria-label={expanded ? t('Collapse') : t('Expand')}
          aria-expanded={expanded}
          onClick={() => onToggle(node.id)}
        >
          {expanded ? (
            <ChevronDown size={14} />
          ) : (
            <ChevronRight size={14} className="rtl:rotate-180" />
          )}
        </button>
      ) : (
        <span className="w-5" />
      )}
      {isInvalid && <AlertTriangle size={14} className="shrink-0" />}
      <span className="min-w-0 truncate" dir="auto">
        {node.label}
      </span>
      {node.hint && (
        <span className="min-w-0 truncate text-xs text-muted-foreground" dir="auto">
          {node.hint}
        </span>
      )}
      <span className="ms-auto shrink-0 text-xs text-muted-foreground">{count}</span>
    </div>
  );
});

type ClassificationTreeProps = {
  tab: ClassificationTab;
  nodes: readonly ClassificationNode[];
  byNode: Map<string, ClassificationEntity[]>;
  placements: ReadonlyMap<string, EntityPlacement>;
  selected: ReadonlySet<string>;
  onSelectionChange: (next: ReadonlySet<string>) => void;
  savingIds: ReadonlySet<string>;
  /** Something is being dragged: every node shows, so it can be dropped on. */
  isDragging: boolean;
};

/** The right panel: the code tree, its drop targets, and the entities under each node. */
export function ClassificationTree({
  tab,
  nodes,
  byNode,
  placements,
  selected,
  onSelectionChange,
  savingIds,
  isDragging,
}: ClassificationTreeProps): ReactElement {
  const [search, setSearch] = useState('');
  const [onlyInUse, setOnlyInUse] = useState(true);
  // Only the sections are open to begin with. A sort code tree has none, so it starts collapsed:
  // opening every code of thousands of entities at once is slow.
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(
    () => new Set(nodes.filter(n => n.kind === 'section').map(n => n.id)),
  );
  // How many entities show under a node, once "Show more" was used.
  const [entityLimits, setEntityLimits] = useState<ReadonlyMap<string, number>>(() => new Map());
  // The sort code branches that were closed: a branch is open until then, so that opening an IRS
  // code still shows everything under it.
  const [collapsedBranches, setCollapsedBranches] = useState<ReadonlySet<string>>(() => new Set());
  const anchorRef = useRef<string | null>(null);

  const counts = useMemo(() => countUnderNodes(nodes, byNode), [nodes, byNode]);
  const visible = useMemo(
    () => visibleNodeIds(nodes, counts, { onlyInUse, search, isDragging, byNode }),
    [nodes, counts, onlyInUse, search, isDragging, byNode],
  );

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const searching = needle !== '';
    const hasVisibleChild = new Set<string>();
    for (const node of nodes) {
      if (node.parentId !== null && visible.has(node.id)) hasVisibleChild.add(node.parentId);
    }
    const depthOf = new Map<string, number>();
    const open = new Map<string, boolean>(); // node is shown and its children are shown
    const labelMatched = new Set<string>(); // the node, or an ancestor, matches the search
    const result: TreeRow[] = [];
    for (const node of nodes) {
      const parentOpen = node.parentId === null ? true : (open.get(node.parentId) ?? false);
      if (!visible.has(node.id) || !parentOpen) continue;
      const depth = node.parentId === null ? 0 : (depthOf.get(node.parentId) ?? 0) + 1;
      depthOf.set(node.id, depth);
      if (
        searching &&
        (node.label.toLowerCase().includes(needle) ||
          (node.parentId !== null && labelMatched.has(node.parentId)))
      ) {
        labelMatched.add(node.id);
      }
      const entities = byNode.get(node.id) ?? [];
      const hasChildren = hasVisibleChild.has(node.id) || entities.length > 0;
      result.push({ type: 'node', node, depth, hasChildren });
      const isOpen = searching || expanded.has(node.id);
      open.set(node.id, isOpen);
      if (isOpen) {
        // An entity that only inherits its IRS code sits under its sort code, which is a branch.
        const { items, children } = nestUnderSortCodes(entities, placements);
        const filtering = searching && !labelMatched.has(node.id);
        const matches = (entity: ClassificationEntity): boolean =>
          entity.name.toLowerCase().includes(needle);
        // While searching, a sort code stays for a matching entity under it, and a matching sort
        // code keeps every entity under it.
        const shown = filtering
          ? items.filter(item => matches(item) || (children.get(item.id) ?? []).some(matches))
          : items;
        const limit = entityLimits.get(node.id) ?? ENTITY_PAGE_SIZE;
        for (const entity of shown.slice(0, limit)) {
          const under = children.get(entity.id);
          if (!under) {
            result.push({ type: 'entity', entity, depth: depth + 1 });
            continue;
          }
          const branchOpen = searching || !collapsedBranches.has(entity.id);
          result.push({
            type: 'entity',
            entity,
            depth: depth + 1,
            branch: { count: under.length, expanded: branchOpen },
          });
          if (!branchOpen) continue;
          const shownUnder = filtering && !matches(entity) ? under.filter(matches) : under;
          const underLimit = entityLimits.get(entity.id) ?? ENTITY_PAGE_SIZE;
          for (const child of shownUnder.slice(0, underLimit)) {
            result.push({ type: 'entity', entity: child, depth: depth + 2, nested: true });
          }
          if (shownUnder.length > underLimit) {
            result.push({
              type: 'more',
              nodeId: entity.id,
              remaining: shownUnder.length - underLimit,
              depth: depth + 2,
            });
          }
        }
        if (shown.length > limit) {
          result.push({
            type: 'more',
            nodeId: node.id,
            remaining: shown.length - limit,
            depth: depth + 1,
          });
        }
      }
    }
    return result;
  }, [nodes, visible, byNode, placements, expanded, collapsedBranches, search, entityLimits]);

  // The entity rows in view, in order: range selection and dragging work on these only.
  const entityIds = useMemo(
    () => rows.flatMap(row => (row.type === 'entity' ? [row.entity.id] : [])),
    [rows],
  );
  const editableIds = useMemo(
    () =>
      new Set(
        rows.flatMap(row =>
          row.type === 'entity' && isEditableEntity(row.entity) ? [row.entity.id] : [],
        ),
      ),
    [rows],
  );

  // Read through a ref so the row callbacks stay stable and the memoised rows do not re-render.
  const latest = useRef({ selected, entityIds, editableIds, onSelectionChange });
  useEffect(() => {
    latest.current = { selected, entityIds, editableIds, onSelectionChange };
  });

  const toggleNode = useCallback((nodeId: string): void => {
    setExpanded(prev => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  }, []);
  const toggleBranch = useCallback((entityId: string): void => {
    setCollapsedBranches(prev => {
      const next = new Set(prev);
      if (next.has(entityId)) next.delete(entityId);
      else next.add(entityId);
      return next;
    });
  }, []);
  const expandNode = useCallback(
    (nodeId: string): void => setExpanded(prev => new Set(prev).add(nodeId)),
    [],
  );
  const showMore = useCallback(
    (nodeId: string): void =>
      setEntityLimits(prev =>
        new Map(prev).set(nodeId, (prev.get(nodeId) ?? ENTITY_PAGE_SIZE) + ENTITY_PAGE_SIZE),
      ),
    [],
  );

  const handleToggle = useCallback((entityId: string, shift: boolean): void => {
    const {
      selected: current,
      entityIds: ordered,
      editableIds: editable,
      onSelectionChange: change,
    } = latest.current;
    change(
      nextSelection(current, ordered, anchorRef.current, entityId, shift, id => editable.has(id)),
    );
    anchorRef.current = entityId;
  }, []);
  // The selection that is in view in this panel, and the row itself.
  const getDragIds = useCallback((entityId: string): string[] => {
    const { selected: current, entityIds: ordered } = latest.current;
    if (!current.has(entityId)) return [entityId];
    return ordered.filter(id => current.has(id));
  }, []);

  return (
    <div className="flex h-full min-h-96 flex-col rounded-md border">
      <div className="flex flex-col gap-2 border-b p-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold">{tab === 'irs' ? t('IRS codes') : t('Sort codes')}</h3>
          <div className="flex items-center gap-1">
            <Input
              value={search}
              onChange={event => setSearch(event.target.value)}
              placeholder={t('Search code, name or entity')}
              className="h-8 max-w-56"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setExpanded(new Set(nodes.map(n => n.id)));
                setCollapsedBranches(new Set());
              }}
            >
              {t('Expand all')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setExpanded(new Set())}
            >
              {t('Collapse all')}
            </Button>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Switch
            id="classification-only-in-use"
            checked={onlyInUse}
            onCheckedChange={setOnlyInUse}
          />
          <Label htmlFor="classification-only-in-use">{t('Only codes in use')}</Label>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {rows.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">
            {onlyInUse && !search ? t('No entity is classified yet.') : t('No codes match.')}
          </p>
        ) : (
          rows.map(row =>
            row.type === 'node' ? (
              <NodeRow
                key={row.node.id}
                node={row.node}
                depth={row.depth}
                count={counts.get(row.node.id) ?? 0}
                hasChildren={row.hasChildren}
                expanded={search.trim() !== '' || expanded.has(row.node.id)}
                isDragging={isDragging}
                onToggle={toggleNode}
                onExpand={expandNode}
              />
            ) : row.type === 'more' ? (
              <div
                key={`more:${row.nodeId}`}
                className="border-b border-border/50 py-1"
                style={{ paddingInlineStart: `${row.depth * INDENT_PX + 8}px` }}
              >
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => showMore(row.nodeId)}
                >
                  {t('Show {count} more ({remaining} not shown)', {
                    count: Math.min(ENTITY_PAGE_SIZE, row.remaining),
                    remaining: row.remaining,
                  })}
                </Button>
              </div>
            ) : (
              <EntityRow
                key={row.entity.id}
                entity={row.entity}
                selected={selected.has(row.entity.id)}
                saving={savingIds.has(row.entity.id)}
                onToggle={handleToggle}
                getDragIds={getDragIds}
                indent={row.depth * INDENT_PX + 8}
                // Under its sort code the row needs no hint of where its code comes from.
                inheritedHint={
                  row.nested ? undefined : inheritedHint(row.entity, placements.get(row.entity.id))
                }
                reserveToggle
                branchExpanded={row.branch?.expanded}
                branchCount={row.branch?.count}
                onToggleBranch={row.branch ? toggleBranch : undefined}
              />
            ),
          )
        )}
      </div>
    </div>
  );
}

function inheritedHint(
  entity: ClassificationEntity,
  placement: EntityPlacement | undefined,
): string | undefined {
  return placement?.inherited && entity.sortCode != null
    ? t('inherited from sort code {code}', { code: entity.sortCode })
    : undefined;
}
