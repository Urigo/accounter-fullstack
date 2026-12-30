import { useState } from 'react';
import { graphql } from 'react-relay';
import { type Row } from '@tanstack/react-table';
import type { TableFeaturesConfig } from '@/lib/table-features.js';
import { t } from '../../i18n/index.js';
import type { RowExtensionQuery } from '../../relay/__generated__/RowExtensionQuery.graphql.js';
import { useSectionQuery } from '../../relay/section-query.js';
import { asUrqlFragment } from '../../relay/shared-fragment-data.js';
import { TableSkeleton } from '../common/index.js';
import { DocumentsTable } from '../documents-table/index.js';
import { TransactionsTable } from '../transactions-table/index.js';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '../ui/accordion.js';
import type { ChargeMatchRow } from './index.js';

const rowExtensionQuery = graphql`
  query RowExtensionQuery($chargeId: UUID!) {
    charge(chargeId: $chargeId) {
      id
      transactions {
        id
        ...sharedFragments_TransactionForTransactionsTableFields @relay(mask: false)
      }
      additionalDocuments {
        id
        ...sharedFragments_TableDocumentsRowFields @relay(mask: false)
      }
    }
  }
`;

interface Props {
  row: Row<TableFeaturesConfig, ChargeMatchRow>;
}

export function ChargeMatchesRowExtensions({ row }: Props) {
  const [openSections, setOpenSections] = useState<string[]>(['transactions', 'documents']);

  const [{ data: chargeData, fetching: fetchingData }] = useSectionQuery<RowExtensionQuery>(
    rowExtensionQuery,
    {
      chargeId: row.original.id ?? '',
    },
    { pause: !row.original.id },
  );

  const transactions = chargeData?.charge.transactions;
  const hasTransactions = !!transactions && transactions.length > 0;
  const documents = chargeData?.charge.additionalDocuments;
  const hasDocuments = !!documents && documents.length > 0;

  return (
    <Accordion
      type="multiple"
      value={openSections}
      onValueChange={setOpenSections}
      className="space-y-4"
    >
      {/* Transactions */}
      {hasTransactions && (
        <AccordionItem value="transactions" className="rounded-lg border-2">
          <div className="px-2 bg-gray-600/10 rounded-t-lg">
            <AccordionTrigger className="p-2" disabled={!hasTransactions}>
              <h3 className="font-semibold text-lg">{t('Transactions')}</h3>
            </AccordionTrigger>
          </div>
          {fetchingData ? (
            <AccordionContent>
              <div className="p-2">
                <TableSkeleton />
              </div>
            </AccordionContent>
          ) : (
            <AccordionContent>
              {transactions && (
                <div className="p-2">
                  <TransactionsTable transactionsProps={asUrqlFragment(transactions)} />
                </div>
              )}
            </AccordionContent>
          )}
        </AccordionItem>
      )}

      {/* Documents */}
      {hasDocuments && (
        <AccordionItem value="documents" className="rounded-lg border-2">
          <div className="px-2 bg-gray-600/10 rounded-t-lg">
            <AccordionTrigger className="p-2" disabled={!hasDocuments}>
              <h3 className="font-semibold text-lg">{t('Documents')}</h3>
            </AccordionTrigger>
          </div>
          {fetchingData ? (
            <AccordionContent>
              <div className="p-2">
                <TableSkeleton />
              </div>
            </AccordionContent>
          ) : (
            <AccordionContent>
              {documents && (
                <div className="p-2">
                  <DocumentsTable documentsProps={asUrqlFragment(documents)} />
                </div>
              )}
            </AccordionContent>
          )}
        </AccordionItem>
      )}
    </Accordion>
  );
}
