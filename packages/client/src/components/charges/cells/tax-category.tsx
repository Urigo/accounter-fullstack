import { type ReactElement } from 'react';
import { FinancialEntityLink } from '../../common/financial-entity-link.js';
import { Indicator } from '../../ui/indicator.js';

export type TaxCategoryProps = {
  taxCategory?: {
    id: string;
    name: string;
  };
  isMissing?: boolean;
};

export const TaxCategory = ({ taxCategory, isMissing }: TaxCategoryProps): ReactElement => {
  return (
    <Indicator inline size={12} disabled={!isMissing} color="red">
      {taxCategory ? (
        <FinancialEntityLink entity={{ ...taxCategory, __typename: 'TaxCategory' }} />
      ) : (
        'N/A'
      )}
    </Indicator>
  );
};
