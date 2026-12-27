'use client';

import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import type { ProfitAndLossTab_data$key } from '../../../../relay/__generated__/ProfitAndLossTab_data.graphql.js';
import { TabsContent } from '../../../ui/tabs.js';
import { PROFIT_AND_LOSS_LAYOUT } from './form-layout.js';
import { FormPart } from './form-parts.js';

const dataFragment = graphql`
  fragment ProfitAndLossTab_data on Shaam6111Data {
    id
    profitAndLoss {
      code
      amount
      label
    }
  }
`;

type ProfitAndLossTabProps = {
  data: ProfitAndLossTab_data$key;
  referenceData?: ProfitAndLossTab_data$key;
  selectedYear: string;
  referenceYear?: string;
  showEmptyFields?: boolean;
};

/** חלק א of form 6111: the profit and loss lines, in the order the paper form prints them */
export function ProfitAndLossTab({
  selectedYear,
  referenceYear,
  data,
  referenceData,
  showEmptyFields = false,
}: ProfitAndLossTabProps): ReactElement {
  const { profitAndLoss } = useFragment(dataFragment, data);
  const referenceReport = useFragment(dataFragment, referenceData);
  return (
    <TabsContent value="profitLoss" className="pt-4">
      <FormPart
        part="חלק א"
        title="נתוני רווח והפסד"
        layout={PROFIT_AND_LOSS_LAYOUT}
        taxYear={selectedYear}
        entries={profitAndLoss}
        referenceEntries={referenceReport?.profitAndLoss}
        referenceYear={referenceReport ? referenceYear : undefined}
        showEmptyFields={showEmptyFields}
      />
    </TabsContent>
  );
}
