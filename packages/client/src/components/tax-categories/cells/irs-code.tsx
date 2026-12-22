import type { ReactElement } from 'react';
import type { AllTaxCategoriesForScreenQuery } from '../../../gql/graphql.js';
import { IrsCodeWithSource } from '../../common/irs-code-with-source.js';

interface Props {
  data: AllTaxCategoriesForScreenQuery['taxCategories'][number];
}

export const IrsCode = ({ data }: Props): ReactElement => (
  <IrsCodeWithSource
    irsCode={data.irsCode}
    defaultIrsCode={data.sortCode?.defaultIrsCode}
    emptyLabel={<span className="text-muted-foreground">N/A</span>}
  />
);
