import type { ReactElement } from 'react';
import type { AllTaxCategoriesForScreenQuery } from '../../../gql/graphql.js';
import { Badge } from '../../ui/badge.js';

interface Props {
  data: AllTaxCategoriesForScreenQuery['taxCategories'][number];
}

/** Whether the year-end exchange revaluation revalues the category's foreign-currency balance */
export const RevalueAtYearEnd = ({ data }: Props): ReactElement => {
  return data.revalueAtYearEnd ? (
    <Badge variant="outline">Revalued</Badge>
  ) : (
    <span className="text-muted-foreground">—</span>
  );
};
