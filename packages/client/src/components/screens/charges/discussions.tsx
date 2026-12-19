import { useCallback, useMemo, useState, type ReactElement } from 'react';
import { Search } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { Input } from '@/components/ui/input.js';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs.js';
import type { DiscussionFilter } from '../../../gql/graphql.js';
import { useDebouncedValue } from '../../../hooks/use-debounced-value.js';
import { useOpenIssuesCount } from '../../../hooks/use-open-issues-count.js';
import { t } from '../../../i18n/index.js';
import { DiscussionsResults } from '../../charges/discussions/discussions-results.js';
import { useDiscussionActions } from '../../charges/discussions/use-discussion-actions.js';
import { PageLayout } from '../../layout/page-layout.js';

/** How long the search box waits after the last key before it asks the server. */
export const SEARCH_DEBOUNCE_MS = 300;

type DiscussionsPageTab = 'open' | 'all';

function emptyMessage(tab: DiscussionsPageTab, text: string): string {
  if (text) {
    return tab === 'open'
      ? t('No open issue mentions “{text}”.', { text })
      : t('No discussion mentions “{text}”.', { text });
  }
  return tab === 'open' ? t('No open issues.') : t('No discussions yet.');
}

/**
 * Every discussion of the businesses the member reads (V4, S2), not only those on a charge in a
 * date range: "Open issues" or "All", narrowed by one search box over the text of the messages.
 * The number of open issues is always shown, zero included. Each result is a discussion with the
 * actions of the charge's section, and a link to its charge.
 */
export function DiscussionsPage(): ReactElement {
  const [params, setParams] = useSearchParams();
  const tab: DiscussionsPageTab = params.get('tab') === 'all' ? 'all' : 'open';
  const [search, setSearch] = useState('');
  const text = useDebouncedValue(search.trim(), SEARCH_DEBOUNCE_MS);
  const openIssues = useOpenIssuesCount();

  const filter = useMemo<DiscussionFilter>(
    () => ({ ...(tab === 'open' ? { openOnly: true } : {}), ...(text ? { text } : {}) }),
    [tab, text],
  );

  // Bumped by every change made here, so the windows on screen are read again.
  const [version, setVersion] = useState(0);
  const changed = useCallback(() => setVersion(current => current + 1), []);
  const { reply, actions } = useDiscussionActions({ businessId: '', onChanged: changed });

  return (
    <PageLayout
      title={t('Discussions')}
      description={t('Notes and issues on charges, documents and transactions')}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={tab}
          onValueChange={value =>
            setParams(value === 'all' ? { tab: 'all' } : {}, { replace: true })
          }
        >
          <TabsList>
            <TabsTrigger value="open" data-open-issues-count={openIssues}>
              {t('Open issues ({count})', { count: openIssues })}
            </TabsTrigger>
            <TabsTrigger value="all">{t('All')}</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="relative w-72">
          <Search className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            className="ps-8"
            placeholder={t('Search the text of discussions')}
            aria-label={t('Search discussions')}
            value={search}
            onChange={event => setSearch(event.target.value)}
          />
        </div>
      </div>
      <DiscussionsResults
        key={JSON.stringify(filter)}
        filter={filter}
        version={version}
        actions={actions}
        onReply={reply}
        empty={emptyMessage(tab, text)}
      />
    </PageLayout>
  );
}
