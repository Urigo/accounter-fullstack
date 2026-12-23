import type { ReactElement } from 'react';
import { Building2 } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { t } from '../../i18n/index.js';
import type { BusinessHeader_business$key } from '../../relay/__generated__/BusinessHeader_business.graphql.js';
import {
  activeStatusBadge,
  EntityPageHeader,
  sinceFact,
  type EntityPageHeaderBadge,
  type EntityPageHeaderFact,
} from '../financial-entity/entity-page-header.js';

const businessFragment = graphql`
  fragment BusinessHeader_business on Business {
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
  business: BusinessHeader_business$key;
}

export function BusinessHeader({ business: key }: Props): ReactElement {
  const business = useFragment(businessFragment, key);

  if (business.__typename !== 'LtdFinancialEntity') {
    // TODO: handle other business types
    return <div />;
  }

  const { isActive, adminInfo, clientInfo } = business;
  const isAdmin = !!adminInfo?.id;
  const isClient = !!clientInfo?.id;
  // TODO: add worker info to the business and uncomment
  // const isWorker = _TBD_;

  const badges: EntityPageHeaderBadge[] = [activeStatusBadge(isActive)];
  if (isAdmin) badges.push({ label: t('Admin'), variant: 'outline' });
  if (isClient) badges.push({ label: t('Client'), variant: 'outline' });
  // if (isWorker) badges.push({ label: 'Worker', variant: 'outline' });

  const facts: EntityPageHeaderFact[] = [];
  if (business.governmentId) facts.push({ label: t('Tax ID'), value: business.governmentId });
  facts.push(sinceFact(business.createdAt));

  return (
    <EntityPageHeader
      icon={Building2}
      title={business.name}
      badges={badges}
      subtitle={t('Business ID: {id}', { id: business.id })}
      facts={facts}
    />
  );
}
