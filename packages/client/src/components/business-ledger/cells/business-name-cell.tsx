import { type ReactElement } from 'react';
import type { FinancialEntityRef } from '@/router/routes.js';
import { FinancialEntityLink } from '../../common/financial-entity-link.js';

type Props = {
  business: FinancialEntityRef & { name: string };
};

export const BusinessNameCell = ({ business }: Props): ReactElement => {
  return <FinancialEntityLink entity={business} className="whitespace-nowrap" />;
};
