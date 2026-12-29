import { Fragment, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import {
  FolderPlus,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
} from 'lucide-react';
import { dropTargetForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import { Button } from '@/components/ui/button.js';
import { cn } from '@/lib/utils.js';
import type { AccountantStatus } from '../../../gql/graphql.js';
import { t } from '../../../i18n/index.js';
import type { RowApproval } from './approval-status.js';
import type { CodeDisplay, RowCode } from './code-slot.js';
import type { RowComments } from './comment-indicator.js';
import type { RowDiff } from './diff-markers.js';
import type { RowAnnotations } from './row-trailing.js';
import { TreeNodeRow, type LedgerFilter } from './tree-node.js';
import type { ApprovalStats, EffectiveApproval } from './utils/approvals.js';
import type { ReportDiff } from './utils/diff.js';
import { buildBranchCodes, type EntityCodesById } from './utils/entity-codes.js';
import { buildNodeStats, type CustomData, type FlatNode, type NodeStats } from './utils/types.js';
import { isNarrowing, type RowVisibility } from './utils/visibility.js';

interface TreePanelProps {
  treeId: 'bank' | 'report';
  title: string;
  nodes: FlatNode<CustomData>[];
  editMode: boolean;
  emptyMessage: string;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  onAddBranch: () => void;
  onToggleExpand: (nodeId: string) => void;
  onRename?: (nodeId: string, currentName: string) => void;
  onDelete?: (nodeId: string) => void;
  /** Opens a branch's rule for the accounts on the other side. Report tree only. */
  onEditOppositeSide?: (nodeId: string) => void;
  /** Differences from the last saved baseline; absent while the diff is suspended. */
  diff?: ReportDiff | null;
  /** Entity ids with ledger activity that the baseline had never seen. */
  newEntityIds?: Set<string>;
  /** Each counted leaf's status, keyed by entity id. Report tree only. */
  leafStatuses?: Map<string, EffectiveApproval>;
  /** Approval counts per node, for branch statuses. Report tree only. */
  approvalStats?: ApprovalStats;
  /** Stages a leaf's status. Without it, leaf statuses are read-only. Report tree only. */
  onLeafApprovalChange?: (entityId: string, status: AccountantStatus) => void;
  /**
   * Stages a status for every counted leaf under a branch. Without it, branch statuses are
   * read-only. Report tree only.
   */
  onBranchApprovalChange?: (branchId: string, status: AccountantStatus) => void;
  /** Why statuses can't be changed right now; all statuses are read-only while it is set. */
  approvalsDisabledReason?: string | null;
  /** Each row's comments annotation, from useCommentsLayer. Report tree only. */
  rowComments?: (node: FlatNode<CustomData>, isGhost: boolean) => RowComments | undefined;
  /**
   * The row overlay: set while the Needs review filter is on (possibly merged with other overlays
   * through mergeVisibility). Only its visible rows render, unless it shows every row, and its
   * force-open branches are shown open without touching their saved isOpen. Report tree only.
   */
  reviewVisibility?: RowVisibility | null;
  /**
   * Branches whose expand toggle stays disabled while they are forced open: those the Needs review
   * filter forces. A branch forced open only by another overlay (a revealed discussion) keeps a
   * working toggle, and `onToggleExpand` decides what its click does. Absent, every forced-open
   * branch is locked. Report tree only.
   */
  lockedOpenIds?: ReadonlySet<string>;
  /** The report's period and owner, which an expanded leaf's ledger records are filtered by. */
  ledgerFilter?: LedgerFilter;
  /** The sort codes layer: set while it is on, absent while it is off. */
  sortCodes?: EntityCodeLayer | null;
  /** The IRS codes layer: set while it is on, absent while it is off. */
  irsCodes?: EntityCodeLayer | null;
}

/** A layer showing one code of each entity (its sort code, its IRS code) in a column. */
export type EntityCodeLayer = {
  /** Each entity's code, by entity id. */
  codes: EntityCodesById;
  /** How the codes are named, shown and picked. */
  display: CodeDisplay;
  /**
   * Saves a new code for a leaf's entity. Returns undefined for a leaf whose code can't be changed
   * here, which then shows it read-only.
   */
  onChangeFor: (node: FlatNode<CustomData>) => ((code: number) => void) | undefined;
  /** Entity ids whose code is being saved. */
  savingIds: ReadonlySet<string>;
};

/**
 * Builds each row's slot for one code layer, or nothing while the layer is off. Branch summaries
 * count live leaves only: a ghost no longer contributes to its branch.
 */
function useRowCode(
  layer: EntityCodeLayer | null,
  nodes: FlatNode<CustomData>[],
  ghostIds: Set<string>,
): (node: FlatNode<CustomData>) => RowCode | undefined {
  const branchCodes = useMemo(
    () => (layer ? buildBranchCodes(nodes, layer.codes) : null),
    [nodes, layer],
  );

  return useMemo(() => {
    return (node: FlatNode<CustomData>): RowCode | undefined => {
      if (!layer || !branchCodes) return undefined;
      const { display } = layer;
      // A ghost is a record of what left the report: it keeps its slot, empty, so the column lines up.
      if (ghostIds.has(node.id)) return { display, kind: 'leaf', code: undefined };
      if (node.droppable) {
        const summary = branchCodes.get(node.id);
        return {
          display,
          kind: 'branch',
          codes: summary?.codes ?? [],
          missing: summary?.missing ?? 0,
        };
      }
      return {
        display,
        kind: 'leaf',
        code: layer.codes.get(node.id),
        onChange: layer.onChangeFor(node),
        isSaving: layer.savingIds.has(node.id),
      };
    };
  }, [layer, branchCodes, ghostIds]);
}

type RenderProps = Pick<
  TreePanelProps,
  'editMode' | 'onToggleExpand' | 'onRename' | 'onDelete' | 'onEditOppositeSide' | 'ledgerFilter'
> & {
  /** The name of each branch, for a rule to name the branch it sends accounts to. */
  branchTextById: ReadonlyMap<string, string>;
  rowAnnotations: (node: FlatNode<CustomData>) => RowAnnotations;
  ghostIds: Set<string>;
  reviewVisibility: RowVisibility | null;
  lockedOpenIds?: ReadonlySet<string>;
};

/**
 * Whether a row renders under its (already rendered) parent. While an overlay narrows the rows (the
 * Needs review filter), only the rows it lists render, plus ghost rows under a rendered parent: a
 * ghost is a record of what left a branch, so it stays with that branch but has no place of its own
 * at the root.
 */
function isShown(node: FlatNode<CustomData>, treeId: string, props: RenderProps): boolean {
  if (node.data.isHidden) return false;
  const { reviewVisibility, ghostIds } = props;
  if (!reviewVisibility?.visibleIds) return true;
  if (reviewVisibility.visibleIds.has(node.id)) return true;
  return ghostIds.has(node.id) && node.parent !== treeId;
}

function renderSubtree(
  nodes: FlatNode<CustomData>[],
  parentId: string,
  depth: number,
  treeId: 'bank' | 'report',
  nodeStats: NodeStats,
  props: RenderProps,
): ReactElement[] {
  return nodes
    .filter(n => n.parent === parentId && isShown(n, treeId, props))
    .map(node => {
      const isForcedOpen = !!props.reviewVisibility?.forceOpenIds.has(node.id);
      return (
        <Fragment key={node.id}>
          <TreeNodeRow
            node={node}
            depth={depth}
            treeId={treeId}
            nodeStats={nodeStats}
            editMode={props.editMode}
            onToggleExpand={props.onToggleExpand}
            onRename={props.onRename}
            onDelete={props.onDelete}
            onEditOppositeSide={props.onEditOppositeSide}
            oppositeSideTargetText={
              node.droppable && node.data.oppositeSide
                ? props.branchTextById.get(node.data.oppositeSide.branchId)
                : undefined
            }
            annotations={props.rowAnnotations(node)}
            isForcedOpen={isForcedOpen}
            isToggleLocked={isForcedOpen && (props.lockedOpenIds?.has(node.id) ?? true)}
            ledgerFilter={props.ledgerFilter}
          />
          {node.droppable &&
            // A ghost branch is a record of a removed subtree, so it always shows what it contained.
            // The Needs review filter opens a row on screen only; the saved isOpen stays as it is.
            (node.data.isOpen || isForcedOpen || props.ghostIds.has(node.id)) &&
            // Sums come from the unfiltered nodeStats, so a branch shows its full total.
            renderSubtree(nodes, node.id, depth + 1, treeId, nodeStats, props)}
        </Fragment>
      );
    });
}

export function TreePanel({
  treeId,
  title,
  nodes,
  editMode,
  emptyMessage,
  isCollapsed = false,
  onToggleCollapse,
  onAddBranch,
  onToggleExpand,
  onRename,
  onDelete,
  onEditOppositeSide,
  diff = null,
  newEntityIds,
  leafStatuses,
  approvalStats,
  onLeafApprovalChange,
  onBranchApprovalChange,
  approvalsDisabledReason = null,
  rowComments,
  reviewVisibility = null,
  lockedOpenIds,
  ledgerFilter,
  sortCodes = null,
  irsCodes = null,
}: TreePanelProps): ReactElement {
  const panelRef = useRef<HTMLDivElement>(null);
  const [isOver, setIsOver] = useState(false);

  useEffect(() => {
    const el = panelRef.current;
    if (!el || !editMode) return undefined;
    return dropTargetForElements({
      element: el,
      getData: () => ({ nodeId: treeId, treeId }),
      onDragEnter: () => setIsOver(true),
      onDragLeave: () => setIsOver(false),
      onDrop: () => setIsOver(false),
    });
  }, [editMode, treeId]);

  // Ghosts are kept out of the live stats — they no longer contribute to any total — but they need
  // their own sums to show what they used to be worth, so they get a separate pass.
  const nodeStats = useMemo(() => {
    const live = buildNodeStats(nodes);
    if (!diff?.ghosts.length) return live;
    for (const [id, stats] of buildNodeStats(diff.ghosts)) {
      live.set(id, stats);
    }
    return live;
  }, [nodes, diff]);

  const renderedNodes = useMemo(
    () => (diff?.ghosts.length ? [...nodes, ...diff.ghosts] : nodes),
    [nodes, diff],
  );

  const ghostIds = useMemo(() => new Set((diff?.ghosts ?? []).map(node => node.id)), [diff]);

  // One builder per layer, combined below into the row's annotations. A new layer adds a builder
  // and a field on RowAnnotations; TreeNodeRow and renderSubtree don't change.
  const rowDiff = useMemo(() => {
    return (nodeId: string): RowDiff | undefined => {
      if (newEntityIds?.has(nodeId)) {
        return { changes: [{ kind: 'added' }] };
      }
      const changes = diff?.byNodeId.get(nodeId);
      if (!changes) return undefined;
      return {
        changes,
        subtreeDelta: diff?.subtreeDelta.get(nodeId),
        isGhost: ghostIds.has(nodeId),
      };
    };
  }, [diff, ghostIds, newEntityIds]);

  const rowApproval = useMemo(() => {
    return (node: FlatNode<CustomData>): RowApproval | undefined => {
      // Ghost rows are records of what left the report, so they have nothing to review.
      if (treeId !== 'report' || ghostIds.has(node.id)) return undefined;
      if (node.droppable) {
        const counts = approvalStats?.get(node.id);
        if (!counts) return undefined;
        return {
          kind: 'branch',
          counts,
          onChange: onBranchApprovalChange
            ? (status: AccountantStatus) => onBranchApprovalChange(node.id, status)
            : undefined,
          disabledReason: approvalsDisabledReason,
        };
      }
      const approval = leafStatuses?.get(node.id);
      if (!approval) return undefined;
      return {
        kind: 'leaf',
        approval,
        onChange: onLeafApprovalChange
          ? (status: AccountantStatus) => onLeafApprovalChange(node.id, status)
          : undefined,
        disabledReason: approvalsDisabledReason,
      };
    };
  }, [
    treeId,
    ghostIds,
    approvalStats,
    leafStatuses,
    onLeafApprovalChange,
    onBranchApprovalChange,
    approvalsDisabledReason,
  ]);

  const rowSortCode = useRowCode(sortCodes, nodes, ghostIds);
  const rowIrsCode = useRowCode(irsCodes, nodes, ghostIds);

  const rowAnnotations = useMemo(
    () =>
      (node: FlatNode<CustomData>): RowAnnotations => ({
        diff: rowDiff(node.id),
        comments: treeId === 'report' ? rowComments?.(node, ghostIds.has(node.id)) : undefined,
        approval: rowApproval(node),
        sortCode: rowSortCode(node),
        irsCode: rowIrsCode(node),
      }),
    [rowDiff, rowApproval, rowComments, rowSortCode, rowIrsCode, treeId, ghostIds],
  );

  const branchTextById = useMemo(
    () => new Map(nodes.filter(node => node.droppable).map(node => [node.id, node.text])),
    [nodes],
  );

  const renderProps: RenderProps = {
    editMode,
    onToggleExpand,
    onRename,
    onDelete,
    onEditOppositeSide,
    branchTextById,
    rowAnnotations,
    ghostIds,
    reviewVisibility: treeId === 'report' ? reviewVisibility : null,
    lockedOpenIds,
    ledgerFilter,
  };

  const hasRootNodes = renderedNodes.some(
    n => n.parent === treeId && isShown(n, treeId, renderProps),
  );
  const hasUnfilteredRootNodes = renderedNodes.some(n => n.parent === treeId && !n.data.isHidden);
  const emptyText =
    isNarrowing(renderProps.reviewVisibility) && hasUnfilteredRootNodes
      ? t('Nothing needs review')
      : emptyMessage;

  const CollapseIcon =
    treeId === 'bank'
      ? isCollapsed
        ? PanelLeftOpen
        : PanelLeftClose
      : isCollapsed
        ? PanelRightOpen
        : PanelRightClose;

  if (isCollapsed) {
    return (
      <div className="flex flex-col h-full w-10 shrink-0 border rounded-lg bg-background overflow-hidden">
        <button
          className="flex-1 flex flex-col items-center justify-center gap-3 hover:bg-muted/50 transition-colors w-full"
          onClick={onToggleCollapse}
          title={t('Expand {title}', { title })}
        >
          <CollapseIcon className="size-4 text-muted-foreground rtl:-scale-x-100" />
          <span className="[writing-mode:vertical-rl] rotate-180 text-sm font-semibold text-muted-foreground select-none">
            {title}
          </span>
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full min-w-0 flex-1 border rounded-lg bg-background overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b bg-muted/30 shrink-0">
        <div className="flex items-center gap-2">
          {onToggleCollapse && (
            <Button
              variant="ghost"
              size="sm"
              className="size-7 p-0 text-muted-foreground"
              onClick={onToggleCollapse}
              title={t('Collapse {title}', { title })}
            >
              <CollapseIcon className="size-4 rtl:-scale-x-100" />
            </Button>
          )}
          <h2 className="font-semibold text-lg">{title}</h2>
        </div>
        {editMode && (
          <Button variant="outline" size="sm" onClick={onAddBranch}>
            <FolderPlus className="size-4 me-2" />
            {t('Add Branch')}
          </Button>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-auto">
        <div
          ref={panelRef}
          className={cn('min-h-[300px] min-w-max transition-colors', isOver && 'bg-accent/50')}
        >
          {hasRootNodes ? (
            renderSubtree(renderedNodes, treeId, 0, treeId, nodeStats, renderProps)
          ) : (
            <div className="flex items-center justify-center h-[300px] w-full text-muted-foreground text-sm">
              {emptyText}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
