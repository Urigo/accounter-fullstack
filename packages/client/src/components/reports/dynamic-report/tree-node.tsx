import { useEffect, useRef, useState, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowLeftRight,
  Building2,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  GripVertical,
  MoreHorizontal,
  PanelTopClose,
  PanelTopOpen,
  User,
} from 'lucide-react';
import {
  attachInstruction,
  extractInstruction,
} from '@atlaskit/pragmatic-drag-and-drop-hitbox/tree-item';
import type { Instruction } from '@atlaskit/pragmatic-drag-and-drop-hitbox/tree-item';
import {
  draggable,
  dropTargetForElements,
} from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import { pointerOutsideOfPreview } from '@atlaskit/pragmatic-drag-and-drop/element/pointer-outside-of-preview';
import { setCustomNativeDragPreview } from '@atlaskit/pragmatic-drag-and-drop/element/set-custom-native-drag-preview';
import { Badge } from '@/components/ui/badge.js';
import { Button } from '@/components/ui/button.js';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu.js';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip.js';
import { cn } from '@/lib/utils.js';
import type { BusinessTransactionsFilter } from '../../../gql/graphql.js';
import { t } from '../../../i18n/index.js';
import { BusinessExtendedInfo } from '../../business-ledger/business-extended-info.js';
import { FinancialEntityLink } from '../../common/financial-entity-link.js';
import { DragOverlayContent } from './drag-overlay.js';
import { RowTrailing, type RowAnnotations } from './row-trailing.js';
import type { DragPayload } from './utils/cross-tree-drop.js';
import { isBranchNode, type CustomData, type FlatNode, type NodeStats } from './utils/types.js';

interface TreeNodeProps {
  node: FlatNode<CustomData>;
  depth: number;
  treeId: 'bank' | 'report';
  nodeStats: NodeStats;
  editMode: boolean;
  onToggleExpand: (nodeId: string) => void;
  onRename?: (nodeId: string, currentName: string) => void;
  onDelete?: (nodeId: string) => void;
  /** Opens this branch's rule for the accounts on the other side. Report tree only. */
  onEditOppositeSide?: (nodeId: string) => void;
  /** The name of the branch this branch's rule sends accounts to, when it has a rule. */
  oppositeSideTargetText?: string;
  /** What each layer says about this row (diff, approval, …). Absent means none has anything. */
  annotations?: RowAnnotations;
  /**
   * An overlay (the Needs review filter, a revealed discussion) shows this branch open whatever its
   * saved isOpen says.
   */
  isForcedOpen?: boolean;
  /**
   * The expand toggle is disabled while the branch is forced open, since a click would flip the
   * saved isOpen without any visible change. Defaults to `isForcedOpen`; a caller that handles the
   * click itself (a revealed discussion lets the branch collapse) passes false.
   */
  isToggleLocked?: boolean;
  /** The report's period and owner, so an expanded leaf lists only the ledger records behind its figure. */
  ledgerFilter?: LedgerFilter;
}

export type LedgerFilter = Pick<BusinessTransactionsFilter, 'fromDate' | 'toDate' | 'ownerIds'>;

const NO_ANNOTATIONS: RowAnnotations = {};

function instructionToIndicator(
  instruction: Instruction | null,
): 'top' | 'bottom' | 'child' | null {
  if (!instruction || instruction.type === 'instruction-blocked') return null;
  if (instruction.type === 'reorder-above') return 'top';
  if (instruction.type === 'reorder-below' || instruction.type === 'reparent') return 'bottom';
  if (instruction.type === 'make-child') return 'child';
  return null;
}

export function TreeNodeRow({
  node,
  depth,
  treeId,
  nodeStats,
  editMode,
  onToggleExpand,
  onRename,
  onDelete,
  onEditOppositeSide,
  oppositeSideTargetText,
  annotations = NO_ANNOTATIONS,
  isForcedOpen = false,
  isToggleLocked = isForcedOpen,
  ledgerFilter,
}: TreeNodeProps): ReactElement {
  const { diff } = annotations;
  const [isDragging, setIsDragging] = useState(false);
  const [dropIndicator, setDropIndicator] = useState<'top' | 'bottom' | 'child' | null>(null);

  const rowRef = useRef<HTMLDivElement>(null);
  const dragHandleRef = useRef<HTMLButtonElement>(null);

  const isExpanded = node.data.isOpen || isForcedOpen;
  const isBranch = isBranchNode(node);
  // A ghost row shows what a node used to contribute before it left the report. It is a record,
  // not a node: it cannot be dragged, dropped onto, renamed or deleted.
  const isGhost = diff?.isGhost === true;
  const isInteractive = editMode && !isGhost;
  const isShownElsewhere = !!node.data.shownFrom;

  // Attach draggable
  useEffect(() => {
    const el = rowRef.current;
    if (!el || !isInteractive) return undefined;
    return draggable({
      element: el,
      dragHandle: dragHandleRef.current ?? undefined,
      getInitialData: (): DragPayload => ({ nodeId: node.id, sourceTreeId: treeId }),
      onGenerateDragPreview({ nativeSetDragImage }) {
        setCustomNativeDragPreview({
          nativeSetDragImage,
          getOffset: pointerOutsideOfPreview({ x: '16px', y: '8px' }),
          render({ container }) {
            const root = createRoot(container);
            root.render(<DragOverlayContent node={node} />);
            return () => root.unmount();
          },
        });
      },
      onDragStart: () => setIsDragging(true),
      onDrop: () => setIsDragging(false),
    });
  }, [isInteractive, node, treeId]);

  // Attach drop target
  useEffect(() => {
    const el = rowRef.current;
    if (!el || !isInteractive) return undefined;
    return dropTargetForElements({
      element: el,
      getData: ({ input, element: el }) =>
        attachInstruction(
          // A leaf shown apart from where it is placed (see splitBySign) takes no drops: its
          // neighbours on screen are not its neighbours in the tree a drop rearranges.
          { nodeId: node.id, treeId, ...(isShownElsewhere ? { ignoreDrop: true } : {}) },
          {
            input,
            element: el,
            currentLevel: depth,
            indentPerLevel: 24,
            mode: isExpanded ? 'expanded' : 'standard',
            block: isShownElsewhere
              ? ['make-child', 'reorder-above', 'reorder-below', 'reparent']
              : node.droppable
                ? []
                : ['make-child'],
          },
        ),
      onDragEnter: ({ self }) =>
        setDropIndicator(instructionToIndicator(extractInstruction(self.data))),
      onDrag: ({ self }) => setDropIndicator(instructionToIndicator(extractInstruction(self.data))),
      onDragLeave: () => setDropIndicator(null),
      onDrop: () => setDropIndicator(null),
    });
  }, [depth, isInteractive, isExpanded, isShownElsewhere, node.droppable, node.id, treeId]);

  const indentPx = depth * 24;

  // Report rows end in fixed-width slots, so each layer's markers line up as a column.
  const withSlots = treeId === 'report';

  if (isBranch) {
    const sum = nodeStats.get(node.id)?.sum ?? 0;
    const leafCount = nodeStats.get(node.id)?.leafCount ?? 0;

    return (
      <div
        ref={rowRef}
        data-node-id={node.id}
        data-tree-id={treeId}
        className={cn(
          'flex flex-col',
          isDragging && 'opacity-50',
          isGhost && 'opacity-60',
          dropIndicator === 'top' && 'border-t-2 border-hc-accent-line',
          dropIndicator === 'bottom' && 'border-b-2 border-hc-accent-line',
          dropIndicator === 'child' && 'bg-accent/30',
        )}
      >
        <div
          className={cn(
            'flex items-center h-10 px-2 hover:bg-muted/50 border-b border-border/50 group',
            diff && diff.changes.length > 0 && !isGhost && 'bg-sky-50',
          )}
          style={{ paddingInlineStart: `${indentPx + 8}px` }}
        >
          {isInteractive && (
            <button
              ref={dragHandleRef}
              className="cursor-grab p-1 text-muted-foreground hover:text-foreground opacity-0 group-hover:opacity-100 transition-opacity"
            >
              <GripVertical className="size-4" />
            </button>
          )}

          <Button
            variant="ghost"
            size="sm"
            className="size-6 p-0"
            data-expand-toggle={node.id}
            disabled={isToggleLocked}
            title={isToggleLocked ? t('Expanded by Needs review') : undefined}
            onClick={() => onToggleExpand(node.id)}
          >
            {isExpanded ? (
              <ChevronDown className="size-4" />
            ) : (
              <ChevronRight className="size-4 rtl:rotate-180" />
            )}
          </Button>

          {isExpanded ? (
            <FolderOpen className="size-4 text-muted-foreground ms-1" />
          ) : (
            <Folder className="size-4 text-muted-foreground ms-1" />
          )}

          <span className={cn('ms-2 font-medium truncate', isGhost && 'line-through')}>
            {node.text}
          </span>

          {node.data.nodeType === 'sort-code-branch' && node.data.sortCode && (
            <Badge variant="outline" className="ms-2 text-xs">
              {t('Sort Code {code}', { code: node.data.sortCode })}
            </Badge>
          )}

          {node.data.oppositeSide && oppositeSideTargetText !== undefined && (
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Badge
                    variant="secondary"
                    className="ms-2 max-w-64 gap-1 text-xs"
                    data-testid="opposite-side-rule"
                  >
                    <ArrowLeftRight className="size-3 shrink-0" />
                    <span className="truncate">
                      {node.data.oppositeSide.side === 'debit'
                        ? t('Debit balances: {branch}', { branch: oppositeSideTargetText })
                        : t('Credit balances: {branch}', { branch: oppositeSideTargetText })}
                    </span>
                  </Badge>
                </TooltipTrigger>
                <TooltipContent>
                  {node.data.oppositeSide.side === 'debit'
                    ? t(
                        'Accounts under this branch with a debit balance are shown and summed under {branch}',
                        { branch: oppositeSideTargetText },
                      )
                    : t(
                        'Accounts under this branch with a credit balance are shown and summed under {branch}',
                        { branch: oppositeSideTargetText },
                      )}
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          )}

          <RowTrailing
            annotations={annotations}
            value={sum}
            valueTooltip={t('Total of all descendants')}
            withSlots={withSlots}
          >
            {!isExpanded && (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Badge variant="outline" className="text-xs">
                      {leafCount}
                    </Badge>
                  </TooltipTrigger>
                  <TooltipContent>{t('{count} entities', { count: leafCount })}</TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}

            {isInteractive && (node.data.nodeType === 'synthetic-branch' || onEditOppositeSide) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="size-6 p-0 opacity-0 group-hover:opacity-100"
                  >
                    <MoreHorizontal className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {onEditOppositeSide && (
                    <DropdownMenuItem onClick={() => onEditOppositeSide(node.id)}>
                      {t('Accounts on the other side…')}
                    </DropdownMenuItem>
                  )}
                  {node.data.nodeType === 'synthetic-branch' && (
                    <>
                      <DropdownMenuItem onClick={() => onRename?.(node.id, node.text)}>
                        {t('Rename')}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="text-destructive"
                        onClick={() => onDelete?.(node.id)}
                      >
                        {t('Delete')}
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </RowTrailing>
        </div>
      </div>
    );
  }

  // Financial entity leaf
  const value = node.data.value ?? 0;
  const entityType = node.data.entityType ?? 'business';

  return (
    <div
      ref={rowRef}
      data-node-id={node.id}
      data-tree-id={treeId}
      className={cn(
        'flex flex-col',
        isDragging && 'opacity-50',
        dropIndicator === 'top' && 'border-t-2 border-hc-accent-line',
        dropIndicator === 'bottom' && 'border-b-2 border-hc-accent-line',
      )}
    >
      <div
        className={cn(
          'flex items-center h-10 px-2 hover:bg-muted/50 border-b border-border/50 group',
          diff && diff.changes.length > 0 && !isGhost && 'bg-sky-50',
        )}
        style={{ paddingInlineStart: `${indentPx + 8}px` }}
      >
        {isInteractive && (
          <button
            ref={dragHandleRef}
            className="cursor-grab p-1 text-muted-foreground hover:text-foreground opacity-0 group-hover:opacity-100 transition-opacity"
          >
            <GripVertical className="size-4" />
          </button>
        )}

        <div className="size-6 flex items-center justify-center">
          {entityType === 'business' ? (
            <Building2 className="size-4 text-muted-foreground" />
          ) : (
            <User className="size-4 text-muted-foreground" />
          )}
        </div>

        {isGhost ? (
          <span className="ms-2 truncate line-through">{node.text}</span>
        ) : (
          // Opens the entity's own page (a tax category's, or the business page) in a new tab, so
          // the report keeps its unsaved edits and expanded rows.
          <FinancialEntityLink
            entity={{ id: node.id, name: node.text, __typename: node.data.entityTypename }}
            className="ms-2 min-w-0 font-normal hover:underline"
          >
            <span className="truncate">{node.text}</span>
          </FinancialEntityLink>
        )}

        {node.data.shownFrom && (
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Badge
                  variant="outline"
                  className="ms-2 max-w-48 gap-1 text-xs"
                  data-testid="shown-from"
                >
                  <ArrowLeftRight className="size-3 shrink-0" />
                  <span className="truncate">
                    {t('Placed under {branch}', { branch: node.data.shownFrom.branchText })}
                  </span>
                </Badge>
              </TooltipTrigger>
              <TooltipContent>
                {node.data.shownFrom.side === 'debit'
                  ? t('Shown here because its balance is a debit')
                  : t('Shown here because its balance is a credit')}
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        )}

        <RowTrailing annotations={annotations} value={value} withSlots={withSlots}>
          {!isGhost && (
            <Button
              variant="ghost"
              size="sm"
              className="size-6 p-0"
              onClick={() => onToggleExpand(node.id)}
            >
              {isExpanded ? (
                <PanelTopClose className="size-4" />
              ) : (
                <PanelTopOpen className="size-4" />
              )}
            </Button>
          )}
        </RowTrailing>
      </div>

      {isExpanded && !isGhost && (
        // `contain-inline-size` keeps the ledger table out of the tree's `min-w-max` sizing (in
        // tree-panel.tsx). Without it the whole tree grows to the table's unwrapped width, so its
        // cells never wrap and the tree scrolls sideways. The panel takes the tree's width, and
        // its own `overflow-x-auto` only kicks in if the table can't fit even when wrapped.
        <div
          className="bg-muted/30 border-b border-border/50 py-2 overflow-x-auto contain-inline-size"
          style={{ paddingInlineStart: `${indentPx + 32}px`, paddingInlineEnd: '8px' }}
        >
          {/* The node's amount is the period's movements, so the card has no opening balance. */}
          <BusinessExtendedInfo
            businessID={node.id}
            filter={ledgerFilter}
            showOpeningBalance={false}
          />
        </div>
      )}
    </div>
  );
}
