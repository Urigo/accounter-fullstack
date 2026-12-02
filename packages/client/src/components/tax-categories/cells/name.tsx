import type { ReactElement } from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/router/routes.js';
import type { AllTaxCategoriesForScreenQuery } from '../../../gql/graphql.js';

interface Props {
  data: AllTaxCategoriesForScreenQuery['taxCategories'][number];
}

export const Name = ({ data }: Props): ReactElement => {
  return (
    <Link
      to={ROUTES.TAX_CATEGORIES.DETAIL(data.id)}
      className="font-medium text-blue-600 hover:underline"
    >
      {data.name}
    </Link>
  );
};
