import type { ReactElement } from 'react';
import type { AllTaxCategoriesForScreenQuery } from '../../../gql/graphql.js';
import { IrsCodeLabel } from '../../common/irs-code-label.js';

interface Props {
  data: AllTaxCategoriesForScreenQuery['taxCategories'][number];
}

export const IrsCode = ({ data }: Props): ReactElement => {
  return data.irsCode == null ? (
    <span className="text-muted-foreground">N/A</span>
  ) : (
    <IrsCodeLabel code={data.irsCode} />
  );
};
