import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { t } from '../../../i18n/index.js';
import { Button } from '../../ui/button.js';
import { Input } from '../../ui/input.js';
import { Label } from '../../ui/label.js';
import { Switch } from '../../ui/switch.js';
import { EntityRow } from './entity-row.js';
import { filterPool } from './utils/placement.js';
import { nextSelection } from './utils/selection.js';
import {
  isEditableEntity,
  type ClassificationEntity,
  type ClassificationSortCode,
  type ClassificationTab,
  type EntityPlacement,
  type PoolFilters,
} from './utils/types.js';

const PAGE_SIZE = 200;

const KIND_OPTIONS: ReadonlyArray<{ value: PoolFilters['kind']; label: string }> = [
  { value: 'all', label: t('All') },
  { value: 'business', label: t('Businesses') },
  { value: 'tax-category', label: t('Tax categories') },
  { value: 'sort-code', label: t('Sort codes') },
];

type EntityPoolProps = {
  tab: ClassificationTab;
  /** Every entity of the books, overrides applied. */
  entities: readonly ClassificationEntity[];
  placements: ReadonlyMap<string, EntityPlacement>;
  sortCodesByKey: ReadonlyMap<number, ClassificationSortCode>;
  selected: ReadonlySet<string>;
  onSelectionChange: (next: ReadonlySet<string>) => void;
  savingIds: ReadonlySet<string>;
};

/** The left panel: the entities to classify, with filters and multi-select. */
export function EntityPool({
  tab,
  entities,
  placements,
  sortCodesByKey,
  selected,
  onSelectionChange,
  savingIds,
}: EntityPoolProps): ReactElement {
  const [filters, setFilters] = useState<PoolFilters>({
    search: '',
    kind: 'all',
    unclassifiedOnly: true,
  });
  // How many rows render, reset to one page whenever a filter changes.

  // Sort codes are listed on the IRS tab only: elsewhere that filter shows everything.
  const kind: PoolFilters['kind'] =
    filters.kind === 'sort-code' && tab !== 'irs' ? 'all' : filters.kind;
  const filterKey = `${filters.search}|${kind}|${filters.unclassifiedOnly}`;
  const [limit, setLimit] = useState({ key: filterKey, value: PAGE_SIZE });
  const shownLimit = limit.key === filterKey ? limit.value : PAGE_SIZE;
  const effectiveFilters = useMemo(() => ({ ...filters, kind }), [filters, kind]);
  const kindOptions =
    tab === 'irs' ? KIND_OPTIONS : KIND_OPTIONS.filter(o => o.value !== 'sort-code');

  const anchorRef = useRef<string | null>(null);

  const filtered = useMemo(
    () => filterPool(entities, placements, effectiveFilters),
    [entities, placements, effectiveFilters],
  );
  const shown = useMemo(() => filtered.slice(0, shownLimit), [filtered, shownLimit]);
  const shownIds = useMemo(() => shown.map(entity => entity.id), [shown]);
  const editableIds = useMemo(
    () => new Set(shown.filter(isEditableEntity).map(entity => entity.id)),
    [shown],
  );

  // Read through a ref so the row callbacks stay stable and the memoised rows do not re-render.
  const latest = useRef({ selected, shownIds, editableIds, onSelectionChange });
  useEffect(() => {
    latest.current = { selected, shownIds, editableIds, onSelectionChange };
  });

  const handleToggle = useCallback((entityId: string, shift: boolean): void => {
    const {
      selected: current,
      shownIds: ordered,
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
    const { selected: current, shownIds: ordered } = latest.current;
    if (!current.has(entityId)) return [entityId];
    return ordered.filter(id => current.has(id));
  }, []);

  const selectAll = (): void => {
    const next = new Set(selected);
    for (const entity of filtered) if (isEditableEntity(entity)) next.add(entity.id);
    onSelectionChange(next);
  };

  const codeLabel = (placement: EntityPlacement | undefined): string | null => {
    if (!placement || placement.code == null) return null;
    if (tab === 'sort') {
      const name = sortCodesByKey.get(placement.code)?.name;
      return name ? `${placement.code} — ${name}` : String(placement.code);
    }
    return String(placement.code);
  };

  return (
    <div className="flex h-full min-h-96 flex-col rounded-md border">
      <div className="flex flex-col gap-2 border-b p-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold">{t('Entities')}</h3>
          <Input
            value={filters.search}
            onChange={event => setFilters(prev => ({ ...prev, search: event.target.value }))}
            placeholder={t('Search name or code')}
            className="h-8 max-w-56"
          />
        </div>
        <div className="flex flex-wrap gap-1">
          {kindOptions.map(option => (
            <Button
              key={option.value}
              type="button"
              size="sm"
              variant={kind === option.value ? 'default' : 'outline'}
              onClick={() => setFilters(prev => ({ ...prev, kind: option.value }))}
            >
              {option.label}
            </Button>
          ))}
        </div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Switch
              id="classification-unclassified-only"
              checked={filters.unclassifiedOnly}
              onCheckedChange={checked =>
                setFilters(prev => ({ ...prev, unclassifiedOnly: checked }))
              }
            />
            <Label htmlFor="classification-unclassified-only">{t('Unclassified only')}</Label>
          </div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <span>{filtered.length}</span>
            {filtered.length > 0 && (
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto p-0"
                onClick={selectAll}
              >
                {t('Select all')}
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {filtered.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">
            {filters.unclassifiedOnly ? t('Nothing left to classify here.') : t('Nothing matches.')}
          </p>
        ) : (
          shown.map(entity => (
            <EntityRow
              key={entity.id}
              entity={entity}
              selected={selected.has(entity.id)}
              saving={savingIds.has(entity.id)}
              onToggle={handleToggle}
              getDragIds={getDragIds}
              codeLabel={codeLabel(placements.get(entity.id))}
              codeInherited={placements.get(entity.id)?.inherited}
            />
          ))
        )}
        {filtered.length > shown.length && (
          <div className="p-2 text-center">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setLimit({ key: filterKey, value: shownLimit + PAGE_SIZE })}
            >
              {t('Show {count} more', {
                count: Math.min(PAGE_SIZE, filtered.length - shown.length),
              })}
            </Button>
          </div>
        )}
      </div>

      {selected.size > 0 && (
        <div className="flex items-center justify-between border-t px-3 py-2 text-sm">
          <span>{t('{count} selected', { count: selected.size })}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onSelectionChange(new Set())}
          >
            {t('Clear')}
          </Button>
        </div>
      )}
    </div>
  );
}
