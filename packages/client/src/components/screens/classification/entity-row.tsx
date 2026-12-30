import { memo, useEffect, useRef, useState, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { Building2, ChevronDown, ChevronRight, FolderTree, Receipt, User } from 'lucide-react';
import { draggable } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import { pointerOutsideOfPreview } from '@atlaskit/pragmatic-drag-and-drop/element/pointer-outside-of-preview';
import { setCustomNativeDragPreview } from '@atlaskit/pragmatic-drag-and-drop/element/set-custom-native-drag-preview';
import { cn } from '@/lib/utils.js';
import { t } from '../../../i18n/index.js';
import type { FinancialEntityTypename } from '../../../router/routes.js';
import { FinancialEntityLink } from '../../common/financial-entity-link.js';
import { Badge } from '../../ui/badge.js';
import { Checkbox } from '../../ui/checkbox.js';
import { Spinner } from '../../ui/spinner.js';
import {
  isEditableEntity,
  type ClassificationDragData,
  type ClassificationEntity,
} from './utils/types.js';

const TYPENAMES: Record<
  Exclude<ClassificationEntity['kind'], 'sort-code'>,
  FinancialEntityTypename
> = {
  business: 'LtdFinancialEntity',
  'tax-category': 'TaxCategory',
  personal: 'PersonalFinancialEntity',
};

function KindIcon({ kind }: { kind: ClassificationEntity['kind'] }): ReactElement {
  const props = { size: 14, className: 'shrink-0 text-muted-foreground' };
  if (kind === 'tax-category') return <Receipt aria-label={t('Tax category')} {...props} />;
  if (kind === 'sort-code') return <FolderTree aria-label={t('Sort code')} {...props} />;
  if (kind === 'personal') return <User aria-label={t('Personal')} {...props} />;
  return <Building2 aria-label={t('Business')} {...props} />;
}

type EntityRowProps = {
  entity: ClassificationEntity;
  selected: boolean;
  /** A write for this entity is in flight. */
  saving: boolean;
  onToggle: (entityId: string, shift: boolean) => void;
  /**
   * The ids a drag starting on this row carries: the whole selection when the row is part of it,
   * the row alone otherwise.
   */
  getDragIds: (entityId: string) => string[];
  /** Left padding in pixels, for a row nested in the tree. */
  indent?: number;
  /** Shown in italics with this hint: the row's code is inherited, not its own. */
  inheritedHint?: string;
  /**
   * Trailing code of the entity, as text: absent (undefined) shows nothing, null shows "—" (no
   * code). Primitives only, so that the row can be memoised.
   */
  codeLabel?: string | null;
  /** The code shown is inherited from the sort code. */
  codeInherited?: boolean;
  /**
   * Set on a sort code that entities inherit their IRS code from: the row is a branch, open or
   * closed, with a toggle in front of it. Undefined on every other row.
   */
  branchExpanded?: boolean;
  /** How many entities sit under the branch. */
  branchCount?: number;
  onToggleBranch?: (entityId: string) => void;
  /**
   * Keeps the space of a branch toggle free on a row that has none, so that the rows of the tree
   * line up whether or not they are branches.
   */
  reserveToggle?: boolean;
};

/**
 * A business or tax category: checkbox, icon, link, and a drag handle for the whole row. Memoised:
 * pass stable callbacks (they take the entity id, so one function serves every row).
 */
export const EntityRow = memo(function EntityRow({
  entity,
  selected,
  saving,
  onToggle,
  getDragIds,
  indent = 0,
  inheritedHint,
  codeLabel,
  codeInherited,
  branchExpanded,
  branchCount,
  onToggleBranch,
  reserveToggle,
}: EntityRowProps): ReactElement {
  const rowRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const editable = isEditableEntity(entity);
  const isBranch = branchExpanded !== undefined;

  // Read at drag start, so the row never re-registers because the selection changed.
  const getDragIdsRef = useRef(getDragIds);
  useEffect(() => {
    getDragIdsRef.current = getDragIds;
  });

  useEffect(() => {
    const el = rowRef.current;
    if (!el || !editable) return undefined;
    return draggable({
      element: el,
      getInitialData: (): ClassificationDragData => ({
        type: 'classification-entities',
        entityIds: getDragIdsRef.current(entity.id),
      }),
      onGenerateDragPreview({ nativeSetDragImage, source }) {
        const ids = (source.data as ClassificationDragData).entityIds;
        setCustomNativeDragPreview({
          nativeSetDragImage,
          getOffset: pointerOutsideOfPreview({ x: '16px', y: '8px' }),
          render({ container }) {
            const root = createRoot(container);
            root.render(
              <div className="rounded-md border bg-background px-3 py-1.5 text-sm shadow-md">
                {ids.length === 1 ? entity.name : `${ids.length} entities`}
              </div>,
            );
            return () => root.unmount();
          },
        });
      },
      onDragStart: () => setIsDragging(true),
      onDrop: () => setIsDragging(false),
    });
  }, [editable, entity.id, entity.name]);

  return (
    <div
      ref={rowRef}
      data-entity-id={entity.id}
      className={cn(
        'flex select-none items-center gap-2 border-b border-border/50 px-2 py-1.5 text-sm',
        editable && 'cursor-grab',
        selected && 'bg-accent/40',
        (isDragging || saving) && 'opacity-50',
        !editable && 'text-muted-foreground',
      )}
      style={indent ? { paddingInlineStart: `${indent}px` } : undefined}
    >
      {isBranch && (
        <button
          type="button"
          className="shrink-0 p-0.5 text-muted-foreground hover:text-foreground"
          aria-label={branchExpanded ? 'Collapse' : 'Expand'}
          aria-expanded={branchExpanded}
          onClick={() => onToggleBranch?.(entity.id)}
        >
          {branchExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
      )}
      {!isBranch && reserveToggle && <span className="w-4.5 shrink-0" />}
      {editable ? (
        <Checkbox
          checked={selected}
          aria-label={t('Select {name}', { name: entity.name })}
          // The click carries the shift key; the checked state is owned by the selection.
          onClick={event => {
            event.stopPropagation();
            onToggle(entity.id, event.shiftKey);
          }}
        />
      ) : (
        <span className="size-4 shrink-0" />
      )}
      <KindIcon kind={entity.kind} />
      <span
        className={cn('min-w-0 truncate', inheritedHint && 'italic')}
        title={inheritedHint}
        dir="auto"
      >
        {entity.kind === 'sort-code' ? (
          // There is no page for a sort code to link to.
          <span className="font-medium">{entity.name}</span>
        ) : (
          <FinancialEntityLink
            entity={{ id: entity.id, __typename: TYPENAMES[entity.kind], name: entity.name }}
            className="font-medium"
          />
        )}
      </span>
      {!entity.isActive && (
        <Badge variant="outline" className="text-muted-foreground">
          {t('inactive')}
        </Badge>
      )}
      {!editable && (
        <Badge variant="outline" className="text-muted-foreground">
          {t('read-only')}
        </Badge>
      )}
      {saving && <Spinner className="size-3" />}
      <span className="ms-auto flex shrink-0 items-center gap-1">
        {isBranch && <span className="text-xs text-muted-foreground">{branchCount}</span>}
        {codeLabel === null && <span className="text-muted-foreground">—</span>}
        {codeLabel != null && <Badge variant="secondary">{codeLabel}</Badge>}
        {codeLabel != null && codeInherited && (
          <span className="text-xs italic text-muted-foreground">{t('inherited')}</span>
        )}
      </span>
    </div>
  );
});
