import { type ReactElement } from 'react';
import type { FinancialEntityRef } from '@/router/routes.js';
import { FinancialEntityLink } from '../../common/financial-entity-link.js';

type Props = {
  business: Pick<FinancialEntityRef, '__typename'> & {
    id?: string;
    name?: string;
  };
};

export const Business = ({ business: { id, __typename, name } }: Props): ReactElement => {
  return id ? <FinancialEntityLink entity={{ id, __typename, name }} /> : <div />;
};
