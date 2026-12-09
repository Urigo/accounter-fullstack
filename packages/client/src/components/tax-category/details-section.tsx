import { useContext, type ReactElement } from 'react';
import { getMembershipRole } from '@/helpers/memberships.js';
import { UserContext } from '@/providers/index.js';
import { TaxCategoryFormFieldsFragmentDoc } from '../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../gql/index.js';
import { TaxCategoryForm } from '../common/forms/tax-category-form.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card.js';

/** The roles `updateTaxCategory` admits */
const EDITOR_ROLES = new Set(['business_owner', 'accountant']);

interface Props {
  data: FragmentType<typeof TaxCategoryFormFieldsFragmentDoc>;
  /** Called once a save went through, so the page can reload what it shows. */
  onSaved: () => void;
}

export function DetailsSection({ data, onSaved }: Props): ReactElement {
  const taxCategory = getFragmentData(TaxCategoryFormFieldsFragmentDoc, data);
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
        <CardTitle>Details</CardTitle>
        <CardDescription>Name, sort code and IRS code of this tax category</CardDescription>
      </CardHeader>
      <CardContent>
        <TaxCategoryForm data={data} readOnly={!canEdit} onSaved={onSaved} />
      </CardContent>
    </Card>
  );
}
