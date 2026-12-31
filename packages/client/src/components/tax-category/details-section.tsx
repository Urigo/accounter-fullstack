import { useContext, type ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import { getMembershipRole } from '@/helpers/memberships.js';
import { UserContext } from '@/providers/index.js';
import { t } from '../../i18n/index.js';
import type { DetailsSection_taxCategory$key } from '../../relay/__generated__/DetailsSection_taxCategory.graphql.js';
import { TaxCategoryForm } from '../common/forms/tax-category-form.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card.js';

/** The roles `updateTaxCategory` admits */
const EDITOR_ROLES = new Set(['business_owner', 'accountant']);

// Unmasked: the form takes its fields as plain data (see `taxCategoryFormFragment`).
const taxCategoryFragment = graphql`
  fragment DetailsSection_taxCategory on TaxCategory {
    ownerId
    ...taxCategoryForm_taxCategory @relay(mask: false)
  }
`;

interface Props {
  taxCategory: DetailsSection_taxCategory$key;
  /** Called once a save went through, so the page can reload what it shows. */
  onSaved: () => void;
}

export function DetailsSection({ taxCategory: key, onSaved }: Props): ReactElement {
  const taxCategory = useFragment(taxCategoryFragment, key);
  const { userContext } = useContext(UserContext);

  // The role is the user's in the category's owner. The server's `@requiresAnyRole` checks the role
  // in the user's primary membership, so for a user in several businesses Save is an approximation:
  // the server stays authoritative.
  const ownerId = taxCategory.ownerId ?? userContext?.context.adminBusinessId;
  const role = getMembershipRole(userContext?.context, ownerId);
  const canEdit = !!role && EDITOR_ROLES.has(role);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Details')}</CardTitle>
        <CardDescription>{t('Name, sort code and IRS code of this tax category')}</CardDescription>
      </CardHeader>
      <CardContent>
        <TaxCategoryForm taxCategory={taxCategory} readOnly={!canEdit} onSaved={onSaved} />
      </CardContent>
    </Card>
  );
}
