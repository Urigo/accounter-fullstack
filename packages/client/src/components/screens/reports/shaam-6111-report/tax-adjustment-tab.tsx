'use client';

import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import type { TaxAdjustmentTab_data$key } from '../../../../relay/__generated__/TaxAdjustmentTab_data.graphql.js';
import { TabsContent } from '../../../ui/tabs.js';
import { layoutLines, TAX_ADJUSTMENT_LAYOUT } from './form-layout.js';
import { FormPart } from './form-parts.js';
import { ManualAmountsDialog } from './manual-amounts-dialog.js';
import { useCanEditShaam6111Settings } from './use-can-edit-settings.js';

const dataFragment = graphql`
  fragment TaxAdjustmentTab_data on Shaam6111Data {
    id
    taxAdjustment {
      code
      amount
      label
      computedAmount
    }
  }
`;

/** Lines that are always computed, and so take no manual amount */
const COMPUTED_ONLY_CODES = new Set([100, 104, 370, 400, 500]);

type TaxAdjustmentTabProps = {
  data: TaxAdjustmentTab_data$key;
  referenceData?: TaxAdjustmentTab_data$key;
  referenceYear?: string;
  showEmptyFields?: boolean;
  businessId: string;
  year: number;
  overrides: readonly { code: number; amount: number }[];
  onOverridesSaved?: () => void;
};

/** חלק ב of form 6111: the tax adjustment report, in the order the paper form prints it */
export function TaxAdjustmentTab({
  data,
  referenceData,
  referenceYear,
  showEmptyFields = false,
  businessId,
  year,
  overrides,
  onOverridesSaved,
}: TaxAdjustmentTabProps): ReactElement {
  const { taxAdjustment } = useFragment(dataFragment, data);
  const canEdit = useCanEditShaam6111Settings(businessId);
  const referenceReport = useFragment(dataFragment, referenceData);
  const manualLines = layoutLines(TAX_ADJUSTMENT_LAYOUT)
    .filter(({ code }) => !COMPUTED_ONLY_CODES.has(code))
    .map(({ code, label }) => {
      const entry = taxAdjustment.find(e => e.code === code);
      return { code, label, amount: entry?.computedAmount ?? entry?.amount ?? 0 };
    });

  return (
    <TabsContent value="taxAdjustment" className="pt-4">
      <FormPart
        part="חלק ב"
        title="נתוני דוח התאמה למס"
        layout={TAX_ADJUSTMENT_LAYOUT}
        taxYear={String(year)}
        entries={taxAdjustment}
        referenceEntries={referenceReport?.taxAdjustment}
        referenceYear={referenceReport ? referenceYear : undefined}
        showEmptyFields={showEmptyFields}
        actions={
          canEdit && (
            <ManualAmountsDialog
              businessId={businessId}
              year={year}
              lines={manualLines}
              overrides={overrides}
              onSaved={onOverridesSaved}
            />
          )
        }
      />
    </TabsContent>
  );
}
