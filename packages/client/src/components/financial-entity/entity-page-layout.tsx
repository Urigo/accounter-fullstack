import { useContext, useEffect, type ReactElement, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs.js';
import { FiltersContext } from '@/providers/filters-context.js';
import { resolveEntityTab } from './resolve-entity-tab.js';
import { useEntityTab } from './use-entity-tab.js';
import { TAB_ATTRIBUTE, usePrefetchTabs, type TabPrefetch } from './use-prefetch-tabs.js';

export interface EntityTab<T extends string = string> {
  /** The `?tab=` value */
  value: T;
  label: string;
  icon: LucideIcon;
  content: ReactNode;
  /** `false` removes the tab entirely: no trigger, no content, and its URL value falls back. */
  enabled?: boolean;
  /** `false` keeps the content reachable by URL but gives it no trigger. */
  listed?: boolean;
  /**
   * Fetches what the tab's content will read, before it opens: the pointer heading for its
   * trigger starts it. For a tab that loads data of its own; one that reads the page's query has
   * nothing to fetch.
   */
  prefetch?: TabPrefetch;
}

export interface EntityPageLayoutProps<T extends string> {
  header: ReactNode;
  tabs: readonly EntityTab<T>[];
  /** Shown for a missing, unknown or disabled `?tab=`. If it is not enabled, the first enabled tab is. */
  defaultTab: T;
}

/**
 * Tailwind only generates class names it finds as literals in the source, so the column count
 * can't be interpolated into a class: each count spells out its classes here. Counts above the
 * largest entry wrap onto another row.
 */
const MAX_GRID_COLUMNS = 8;
const TAB_GRID_CLASSES: Record<number, string> = {
  1: 'grid-cols-1 sm:grid-cols-1 lg:grid-cols-1',
  2: 'grid-cols-2 sm:grid-cols-2 lg:grid-cols-2',
  3: 'grid-cols-3 sm:grid-cols-3 lg:grid-cols-3',
  4: 'grid-cols-4 sm:grid-cols-4 lg:grid-cols-4',
  5: 'grid-cols-5 sm:grid-cols-4 lg:grid-cols-5',
  6: 'grid-cols-6 sm:grid-cols-4 lg:grid-cols-6',
  7: 'grid-cols-7 sm:grid-cols-4 lg:grid-cols-7',
  8: 'grid-cols-8 sm:grid-cols-4 lg:grid-cols-8',
};

function gridClasses(visibleTabs: number): string {
  return TAB_GRID_CLASSES[Math.min(Math.max(visibleTabs, 1), MAX_GRID_COLUMNS)];
}

/** Shell of an entity detail page: a header above a URL-driven tab strip and the active tab. */
export function EntityPageLayout<T extends string>({
  header,
  tabs,
  defaultTab,
}: EntityPageLayoutProps<T>): ReactElement {
  const { setFiltersContext } = useContext(FiltersContext);

  useEffect(() => {
    setFiltersContext(null);
  }, [setFiltersContext]);

  const enabledTabs = tabs.filter(tab => tab.enabled !== false);
  const listedTabs = enabledTabs.filter(tab => tab.listed !== false);
  const enabledValues = enabledTabs.map(tab => tab.value);
  const [activeTab, setTab] = useEntityTab(
    enabledValues,
    resolveEntityTab(null, enabledValues, defaultTab),
  );
  const prefetchHandlers = usePrefetchTabs(
    tab => enabledTabs.find(candidate => candidate.value === tab)?.prefetch,
    activeTab,
  );

  return (
    <div className="min-h-screen bg-background">
      {header}

      <main className="container mx-auto px-4 py-6 md:px-6 lg:px-8 max-w-7xl">
        <Tabs
          value={activeTab}
          onValueChange={value => {
            const tab = enabledTabs.find(candidate => candidate.value === value);
            if (tab) setTab(tab.value);
          }}
          className="w-full"
        >
          <TabsList
            {...prefetchHandlers}
            className={`grid w-full ${gridClasses(listedTabs.length)} mb-6 h-auto gap-1 bg-muted/50 p-1`}
          >
            {listedTabs.map(({ value, label, icon: Icon }) => (
              <TabsTrigger
                key={value}
                value={value}
                {...{ [TAB_ATTRIBUTE]: value }}
                className="flex items-center gap-2 data-[state=active]:bg-background"
              >
                <Icon className="h-4 w-4" />
                <span className="hidden sm:inline">{label}</span>
              </TabsTrigger>
            ))}
          </TabsList>

          {enabledTabs.map(({ value, content }) => (
            <TabsContent key={value} value={value} className="mt-0">
              {content}
            </TabsContent>
          ))}
        </Tabs>
      </main>
    </div>
  );
}
