import type { ReactElement } from 'react';
import { format } from 'date-fns';
import { Building2 } from 'lucide-react';
import { BusinessHeaderFragmentDoc } from '../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../gql/index.js';
import {
  EntityPageHeader,
  type EntityPageHeaderBadge,
  type EntityPageHeaderFact,
} from '../financial-entity/entity-page-header.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment BusinessHeader on Business {
    __typename
    id
    name
    createdAt
    isActive
    ... on LtdFinancialEntity {
      governmentId
      adminInfo {
        id
      }
      clientInfo {
        id
      }
    }
  }
`;

interface Props {
  data?: FragmentType<typeof BusinessHeaderFragmentDoc>;
}

export function BusinessHeader({ data }: Props): ReactElement {
  const business = getFragmentData(BusinessHeaderFragmentDoc, data);

  if (!business || business.__typename !== 'LtdFinancialEntity') {
    // TODO: handle other business types
    return <div />;
  }

  const { isActive, adminInfo, clientInfo } = business;
  const isAdmin = !!adminInfo?.id;
  const isClient = !!clientInfo?.id;
  // TODO: add worker info to the business and uncomment
  // const isWorker = _TBD_;

  const badges: EntityPageHeaderBadge[] = [
    isActive
      ? { label: 'Active', variant: 'secondary' }
      : { label: 'Inactive', variant: 'destructive' },
  ];
  if (isAdmin) badges.push({ label: 'Admin', variant: 'outline' });
  if (isClient) badges.push({ label: 'Client', variant: 'outline' });
  // if (isWorker) badges.push({ label: 'Worker', variant: 'outline' });

  const facts: EntityPageHeaderFact[] = [];
  if (business.governmentId) facts.push({ label: 'Tax ID', value: business.governmentId });
  facts.push({ label: 'Since', value: format(business.createdAt, 'MMM yyyy') });

  return (
    <EntityPageHeader
      icon={Building2}
      title={business.name}
      badges={badges}
      subtitle={`Business ID: ${business.id}`}
      facts={facts}
    />
  );
}
