import { type ReactElement } from 'react';
import type { NamedFinancialEntityRef } from '@/router/routes.js';
import { FinancialEntityLink } from '../../common/financial-entity-link.js';

type Props = {
  business: NamedFinancialEntityRef;
};

export const BusinessNameCell = ({ business }: Props): ReactElement => {
  return <FinancialEntityLink entity={business} className="whitespace-nowrap" />;
};
