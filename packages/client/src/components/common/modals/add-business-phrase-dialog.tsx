import { useContext, useEffect, useState, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { phraseConflictError } from '../../../helpers/list-input-validation.js';
import { useUpdateBusiness } from '../../../hooks/use-update-business.js';
import { t } from '../../../i18n/index.js';
import { UserContext } from '../../../providers/user-context.js';
import type { AddBusinessPhraseDialogQuery } from '../../../relay/__generated__/AddBusinessPhraseDialogQuery.graphql.js';
import { useFormQuery } from '../../../relay/form-query.js';
import { Badge } from '../../ui/badge.js';
import { Button } from '../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog.js';
import { Input } from '../../ui/input.js';
import { Label } from '../../ui/label.js';
import { Spinner } from '../../ui/spinner.js';

const addBusinessPhraseDialogQuery = graphql`
  query AddBusinessPhraseDialogQuery($businessId: UUID!) {
    business(id: $businessId) {
      __typename
      id
      name
      ... on LtdFinancialEntity {
        suggestions {
          phrases
        }
      }
    }
  }
`;

type Props = {
  businessId: string;
  /** The transaction description, offered (editable) as the new phrase. */
  description: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/**
 * Offers to add a transaction description to a business's auto-match phrases, so that later
 * transactions with the same description are suggested that business.
 */
export function AddBusinessPhraseDialog({
  businessId,
  description,
  open,
  onOpenChange,
}: Props): ReactElement {
  const { data, fetching, error } = useFormQuery<AddBusinessPhraseDialogQuery>(
    addBusinessPhraseDialogQuery,
    { businessId },
    { pause: !open },
  );
  const { updateBusiness, fetching: updating } = useUpdateBusiness();
  const { userContext } = useContext(UserContext);

  const [phrase, setPhrase] = useState(description.trim());
  useEffect(() => {
    if (open) {
      setPhrase(description.trim());
    }
  }, [open, description]);

  const business = data?.business;
  // Only a business (not a person or tax category) carries auto-match phrases.
  const supportsPhrases = business?.__typename === 'LtdFinancialEntity';
  useEffect(() => {
    if (open && business && !supportsPhrases) {
      onOpenChange(false);
    }
  }, [open, business, supportsPhrases, onOpenChange]);

  const currentPhrases =
    business && 'suggestions' in business ? (business.suggestions?.phrases ?? []) : [];
  const trimmed = phrase.trim();
  const conflict = phraseConflictError(currentPhrases, trimmed);
  const ownerId = userContext?.context.adminBusinessId;
  const canAdd =
    !!business && supportsPhrases && trimmed !== '' && !conflict && !!ownerId && !updating;

  const add = async (): Promise<void> => {
    if (!canAdd) {
      return;
    }
    const updated = await updateBusiness({
      businessId,
      ownerId,
      fields: { suggestions: { phrases: [...currentPhrases, trimmed] } },
    });
    if (updated) {
      onOpenChange(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onClick={event => event.stopPropagation()}>
        <DialogHeader>
          <DialogTitle>
            {t("Add to {name}'s phrases?", { name: business?.name ?? t('the business') })}
          </DialogTitle>
          <DialogDescription>
            {t(
              'Transactions whose description contains this phrase will be suggested this counterparty. Shorten it to the part that stays the same between transactions.',
            )}
          </DialogDescription>
        </DialogHeader>

        {fetching && !data ? (
          <div className="flex justify-center py-4">
            <Spinner />
          </div>
        ) : error ? (
          <p className="text-sm text-red-600">{t("Could not load the business's phrases.")}</p>
        ) : (
          <form
            className="flex flex-col gap-3"
            onSubmit={event => {
              event.preventDefault();
              void add();
            }}
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="business-phrase-input">{t('Phrase')}</Label>
              <Input
                id="business-phrase-input"
                value={phrase}
                onChange={event => setPhrase(event.target.value)}
                aria-invalid={!!conflict}
              />
              {conflict && <p className="text-sm text-red-600">{conflict}</p>}
            </div>
            {currentPhrases.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <span className="text-sm text-gray-500">{t('Current phrases')}</span>
                <div className="flex flex-wrap gap-1">
                  {currentPhrases.map(existing => (
                    <Badge key={existing} variant="secondary">
                      {existing}
                    </Badge>
                  ))}
                </div>
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                {t('Skip')}
              </Button>
              <Button type="submit" disabled={!canAdd}>
                {updating && <Spinner />}
                {t('Add phrase')}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
