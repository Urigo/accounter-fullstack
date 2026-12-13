import { type ReactElement } from 'react';
import { FinancialEntityLink } from '../../common/financial-entity-link.js';

type Props = {
  taxCategory: {
    id?: string;
    name?: string;
  };
};

export const TaxCategory = ({ taxCategory }: Props): ReactElement => {
  const { id, name } = taxCategory ?? {};
  return (
    <p className="text-sm font-medium">
      {id ? <FinancialEntityLink entity={{ id, name, __typename: 'TaxCategory' }} /> : name}
    </p>
  );
};
