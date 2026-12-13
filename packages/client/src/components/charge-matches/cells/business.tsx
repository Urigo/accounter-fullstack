import { type ReactElement } from 'react';
import type { NamedFinancialEntityRef } from '@/router/routes.js';
import { FinancialEntityLink } from '../../common/financial-entity-link.js';

type Props = {
  business?: NamedFinancialEntityRef | null;
};

export const Business = ({ business }: Props): ReactElement => {
  return business ? <FinancialEntityLink entity={business} /> : <div />;
};
