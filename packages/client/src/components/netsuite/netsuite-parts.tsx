import type { ReactElement } from 'react';
import { ExternalLink } from 'lucide-react';
import { NetSuiteSyncState } from '../../gql/schema-types.js';
import { t, tc } from '../../i18n/index.js';
import { Badge } from '../ui/badge.js';

/** Opens the record in NetSuite, in a tab of its own. */
export function NetSuiteLink({
  url,
  label,
}: {
  url: string;
  /** The number NetSuite gave the record; a new record may have none yet */
  label: string | null | undefined;
}): ReactElement {
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 whitespace-nowrap text-blue-700 hover:underline"
      onClick={event => event.stopPropagation()}
    >
      <bdi>{label || tc('action', 'Open')}</bdi>
      <ExternalLink className="size-3.5" aria-label={t('Opens NetSuite in a new tab')} />
    </a>
  );
}

export type NetSuiteRecordState = {
  readonly syncState: NetSuiteSyncState;
  readonly number: string | null | undefined;
  readonly netSuiteUrl: string | null | undefined;
};

/** Where a record is: a link to it once NetSuite has it, or why it is not there. */
export function NetSuiteState({ document }: { document: NetSuiteRecordState }): ReactElement {
  if (document.syncState === NetSuiteSyncState.Synced && document.netSuiteUrl) {
    return <NetSuiteLink url={document.netSuiteUrl} label={document.number} />;
  }
  return document.syncState === NetSuiteSyncState.Failed ? (
    <Badge variant="outline" className="border-transparent bg-red-100 text-red-900">
      {t('Not taken')}
    </Badge>
  ) : (
    <Badge variant="outline" className="border-transparent bg-gray-200 text-gray-800">
      {t('On its way')}
    </Badge>
  );
}
