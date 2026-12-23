import { useCallback, useContext, useEffect, useMemo, useState, type ReactElement } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery } from 'urql';
import { monitorForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import { ClassificationDataDocument } from '../../../gql/graphql.js';
import { parseUsedInYear, withUsedInYear } from '../../../helpers/used-in-year.js';
import { t } from '../../../i18n/index.js';
import { FiltersContext, UserContext } from '../../../providers/index.js';
import { UsedInYearSelect } from '../../common/inputs/used-in-year-select.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../ui/alert.js';
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs.js';
import { ClassificationTree } from './classification-tree.js';
import { EntityPool } from './entity-pool.js';
import { useClassificationMoves } from './use-classification-moves.js';
import { toClassificationData } from './utils/from-query.js';
import { buildIrsCodeTree } from './utils/irs-code-tree.js';
import { applyOverrides, groupEntitiesByNode } from './utils/placement.js';
import { applySortCodeOverrides, toSortCodeItems } from './utils/sort-code-items.js';
import { buildSortCodeTree } from './utils/sort-code-tree.js';
import {
  isClassificationDragData,
  isClassificationDropData,
  type ClassificationTab,
} from './utils/types.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query ClassificationData($ownerId: String!, $usedInYear: Int) {
    allSortCodesByBusiness(ownerId: $ownerId) {
      id
      key
      name
      defaultIrsCode
    }
    allFinancialEntities(usedInYear: $usedInYear) {
      nodes {
        __typename
        id
        ownerId
        name
        isActive
        irsCode
        sortCode {
          id
          key
        }
      }
    }
  }
`;

/** The selection of one tab: switching tabs starts from an empty one. */
type Selection = { tab: ClassificationTab; ids: ReadonlySet<string> };

export function Classification(): ReactElement {
  const { userContext } = useContext(UserContext);
  const { setFiltersContext } = useContext(FiltersContext);
  // This screen has no footer bar of its own: drop the one the previous screen left behind.
  useEffect(() => {
    setFiltersContext(null);
  }, [setFiltersContext]);
  const ownerId = userContext?.context.adminBusinessId;
  const [searchParams, setSearchParams] = useSearchParams();
  const tab: ClassificationTab = searchParams.get('tab') === 'sort' ? 'sort' : 'irs';
  // Only the entities in use in this year: in a ledger record, transaction, document or misc
  // expense of it. The sort codes are listed whatever the year.
  const usedInYear = useMemo(() => parseUsedInYear(searchParams), [searchParams]);

  const [{ data, fetching, error }, refetch] = useQuery({
    query: ClassificationDataDocument,
    variables: { ownerId: ownerId!, usedInYear },
    pause: !ownerId,
  });

  const loaded = useMemo(() => toClassificationData(data, ownerId), [data, ownerId]);
  // The sort codes are items on both tabs for the moves hook, so that its override pruning sees the
  // refetched sort codes; only the IRS tab displays them. They come first, by key.
  const loadedItems = useMemo(
    () => [...toSortCodeItems(loaded.sortCodes), ...loaded.entities],
    [loaded.sortCodes, loaded.entities],
  );
  const { overrides, savingIds, move } = useClassificationMoves({
    entities: loadedItems,
    sortCodes: loaded.sortCodes,
    tab,
    refetch,
  });

  const entities = useMemo(() => {
    const all = applyOverrides(loadedItems, overrides);
    return tab === 'irs' ? all : all.filter(item => item.kind !== 'sort-code');
  }, [loadedItems, overrides, tab]);
  // The defaults follow an in-flight move of a sort code, so what inherits from it moves with it.
  const sortCodes = useMemo(
    () => (tab === 'irs' ? applySortCodeOverrides(loaded.sortCodes, overrides) : loaded.sortCodes),
    [loaded.sortCodes, overrides, tab],
  );
  const sortCodesByKey = useMemo(
    () => new Map(sortCodes.map(sortCode => [sortCode.key, sortCode])),
    [sortCodes],
  );
  const nodes = useMemo(
    () => (tab === 'irs' ? buildIrsCodeTree() : buildSortCodeTree(sortCodes)),
    [tab, sortCodes],
  );
  const { byNode, placements } = useMemo(
    () => groupEntitiesByNode(entities, tab, sortCodesByKey, nodes),
    [entities, tab, sortCodesByKey, nodes],
  );

  const [selection, setSelection] = useState<Selection>({ tab, ids: new Set() });
  const selected = selection.tab === tab ? selection.ids : EMPTY_SELECTION;
  const onSelectionChange = useCallback(
    (ids: ReadonlySet<string>) => setSelection({ tab, ids }),
    [tab],
  );

  const [isDragging, setIsDragging] = useState(false);
  useEffect(
    () =>
      monitorForElements({
        canMonitor: ({ source }) => isClassificationDragData(source.data),
        onDragStart: () => setIsDragging(true),
        onDrop({ source, location }) {
          setIsDragging(false);
          if (!isClassificationDragData(source.data)) return;
          const target = location.current.dropTargets.find(t => isClassificationDropData(t.data));
          if (!target || !isClassificationDropData(target.data)) return;
          const { entityIds } = source.data;
          // Only the entities that were written leave the selection, once their write is done; the
          // rest stay selected so a failed move can be retried. The outcome is reported by a toast.
          void move(entityIds, target.data.assignCode).then(({ movedIds }) => {
            if (movedIds.length === 0) return;
            const moved = new Set(movedIds);
            setSelection(prev => ({
              tab: prev.tab,
              ids: new Set([...prev.ids].filter(id => !moved.has(id))),
            }));
          });
        },
      }),
    [move],
  );

  const onTabChange = (value: string): void =>
    setSearchParams(
      prev => {
        const next = new URLSearchParams(prev);
        next.set('tab', value === 'sort' ? 'sort' : 'irs');
        return next;
      },
      { replace: true },
    );

  // A new history entry, unlike a tab switch: a different year is a different list to go back from.
  const onUsedInYearChange = useCallback(
    (year: number | undefined): void => setSearchParams(prev => withUsedInYear(prev, year)),
    [setSearchParams],
  );

  let content: ReactElement;
  if (error && !data) {
    content = (
      <Alert variant="destructive">
        <AlertTitle>{t('Could not load the classification')}</AlertTitle>
        <AlertDescription>{error.message}</AlertDescription>
      </Alert>
    );
  } else if (!ownerId || (fetching && !data)) {
    content = (
      <div className="flex flex-row justify-center">
        <AccounterBarSpinner />
      </div>
    );
  } else {
    content = (
      <div className="grid grid-cols-1 gap-4 lg:h-170 lg:grid-cols-3">
        <div className="min-h-0 lg:col-span-1">
          <EntityPool
            tab={tab}
            entities={entities}
            placements={placements}
            sortCodesByKey={sortCodesByKey}
            selected={selected}
            onSelectionChange={onSelectionChange}
            savingIds={savingIds}
          />
        </div>
        <div className="min-h-0 lg:col-span-2">
          <ClassificationTree
            // Expansion state is per tab.
            key={tab}
            tab={tab}
            nodes={nodes}
            byNode={byNode}
            placements={placements}
            selected={selected}
            onSelectionChange={onSelectionChange}
            savingIds={savingIds}
            isDragging={isDragging}
          />
        </div>
      </div>
    );
  }

  return (
    <PageLayout
      title={t('Classification')}
      description={t(
        'Sort businesses and tax categories into IRS codes and sort codes, and give sort codes a default IRS code, by dragging them onto the tree',
      )}
    >
      <div className="flex flex-row flex-wrap items-center justify-between gap-2">
        <Tabs value={tab} onValueChange={onTabChange}>
          <TabsList>
            <TabsTrigger value="irs">{t('IRS codes')}</TabsTrigger>
            <TabsTrigger value="sort">{t('Sort codes')}</TabsTrigger>
          </TabsList>
        </Tabs>
        <UsedInYearSelect value={usedInYear} onChange={onUsedInYearChange} className="w-32" />
      </div>
      {content}
    </PageLayout>
  );
}

const EMPTY_SELECTION: ReadonlySet<string> = new Set();
