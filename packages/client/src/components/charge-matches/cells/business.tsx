import { type ReactElement } from 'react';
import type { FinancialEntityRef } from '@/router/routes.js';
import { FinancialEntityLink } from '../../common/financial-entity-link.js';

type Props = {
  business?: (FinancialEntityRef & { name: string }) | null;
};

export const Business = ({ business }: Props): ReactElement => {
  return business ? <FinancialEntityLink entity={business} /> : <div />;
};
