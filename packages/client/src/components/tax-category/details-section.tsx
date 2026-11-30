import type { ReactElement } from 'react';
import type { TaxCategoryFormFieldsFragmentDoc } from '../../gql/graphql.js';
import type { FragmentType } from '../../gql/index.js';
import { TaxCategoryForm } from '../common/forms/tax-category-form.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card.js';

interface Props {
  data: FragmentType<typeof TaxCategoryFormFieldsFragmentDoc>;
}

export function DetailsSection({ data }: Props): ReactElement {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Details</CardTitle>
        <CardDescription>Name, sort code and IRS code of this tax category</CardDescription>
      </CardHeader>
      <CardContent>
        <TaxCategoryForm data={data} readOnly />
      </CardContent>
    </Card>
  );
}
