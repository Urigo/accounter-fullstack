'use client';

import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import type { BalanceSheetTab_data$key } from '../../../../relay/__generated__/BalanceSheetTab_data.graphql.js';
import { TabsContent } from '../../../ui/tabs.js';
import { BALANCE_SHEET_LAYOUT } from './form-layout.js';
import { FormPart } from './form-parts.js';

const dataFragment = graphql`
  fragment BalanceSheetTab_data on Shaam6111Data {
    id
    balanceSheet {
      code
      amount
      label
    }
  }
`;

type BalanceSheetTabProps = {
  data: BalanceSheetTab_data$key;
  referenceData?: BalanceSheetTab_data$key;
  selectedYear: string;
  referenceYear?: string;
  showEmptyFields?: boolean;
};

/**
 * חלק ג of form 6111: the balance sheet, assets first and then liabilities and equity, in the order
 * the paper form prints them
 */
export function BalanceSheetTab({
  data,
  referenceData,
  selectedYear,
  referenceYear,
  showEmptyFields = false,
}: BalanceSheetTabProps): ReactElement {
  const report = useFragment(dataFragment, data);
  const referenceReport = useFragment(dataFragment, referenceData);
  return (
    <TabsContent value="balanceSheet" className="pt-4">
      <FormPart
        part="חלק ג"
        title="נתוני המאזן"
        layout={BALANCE_SHEET_LAYOUT}
        taxYear={selectedYear}
        entries={report.balanceSheet ?? []}
        referenceEntries={referenceReport?.balanceSheet ?? undefined}
        referenceYear={referenceReport ? referenceYear : undefined}
        showEmptyFields={showEmptyFields}
      />
    </TabsContent>
  );
}
