import { useCallback, useEffect, type ReactElement } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { graphql } from 'react-relay';
import { t } from '../../../../i18n/index.js';
import { ChargeRefreshScope } from '../../../../providers/charge-refresh.js';
import type { SimilarChargesFollowUp } from '../../../../providers/follow-ups.js';
import type { SimilarChargesFollowUpDialogQuery } from '../../../../relay/__generated__/SimilarChargesFollowUpDialogQuery.graphql.js';
import { useFormQuery } from '../../../../relay/form-query.js';
import { RelayProvider } from '../../../../relay/relay-provider.js';
import { fetchSectionQuery } from '../../../../relay/section-query.js';
import { Dialog, DialogContent, DialogDescription } from '../../../ui/dialog.js';
import { AccounterLoader } from '../../loaders/loader.js';
import { SimilarChargesTable } from './similar-charges-table.js';

const query = graphql`
  query SimilarChargesFollowUpDialogQuery(
    $chargeId: UUID!
    $withMissingTags: Boolean!
    $withMissingDescription: Boolean!
    $tagsDifferentThan: [String!]
    $descriptionDifferentThan: String
  ) {
    similarCharges(
      chargeId: $chargeId
      withMissingTags: $withMissingTags
      withMissingDescription: $withMissingDescription
      tagsDifferentThan: $tagsDifferentThan
      descriptionDifferentThan: $descriptionDifferentThan
    ) {
      id
      ...SimilarChargesTable_charges
    }
  }
`;

type Criteria = Pick<
  SimilarChargesFollowUp,
  'chargeId' | 'tagIds' | 'description' | 'showChargesWithExistingSuggestions'
>;

function similarChargesVariables({
  chargeId,
  tagIds,
  description,
  showChargesWithExistingSuggestions: showExisting,
}: Criteria) {
  return {
    chargeId,
    withMissingTags: !showExisting && !!tagIds,
    withMissingDescription: !showExisting && !!description,
    tagsDifferentThan: showExisting ? tagIds?.map(tag => tag.id) : undefined,
    descriptionDifferentThan: showExisting ? description : undefined,
  };
}

/** How many charges are like this one and could take the same tags or description. */
export async function countSimilarCharges(criteria: Criteria): Promise<number> {
  // The charge was changed just now: `fetchSectionQuery` always asks the server.
  const data = await fetchSectionQuery<SimilarChargesFollowUpDialogQuery>(
    query,
    similarChargesVariables(criteria),
  );
  return data.similarCharges.length;
}

type Props = {
  followUp: SimilarChargesFollowUp;
  /** The dialog was closed without a decision: the follow-up stays in the inbox. */
  onClose: () => void;
  /** The follow-up is done: approved, or nothing is left to apply it to. */
  onResolved: () => void;
};

/**
 * Reviews a similar-charges follow-up: the charges like the one just edited, to apply the same tags
 * or description to. Closing it (Escape, a click outside) keeps the follow-up for later.
 */
export function SimilarChargesFollowUpDialog({
  followUp,
  onClose,
  onResolved,
}: Props): ReactElement {
  const { tagIds, description } = followUp;
  // Asked each time it opens: charges may have been edited since the offer was made.
  const { data, fetching, error } = useFormQuery<SimilarChargesFollowUpDialogQuery>(
    query,
    similarChargesVariables(followUp),
  );

  // The table reports "close" both after an approval and when it has nothing to show; either way
  // the follow-up is done.
  const onTableOpenChange = useCallback(
    (next: boolean) => {
      if (!next) {
        onResolved();
      }
    },
    [onResolved],
  );

  // Answered, and nothing similar is left (all edited meanwhile): the follow-up is done.
  useEffect(() => {
    if (!fetching && !error && data && data.similarCharges.length === 0) {
      onResolved();
    }
  }, [fetching, error, data, onResolved]);

  return (
    <Dialog
      open
      onOpenChange={next => {
        if (!next) {
          onClose();
        }
      }}
    >
      <DialogContent
        className="grid-cols-[minmax(0,1fr)] overflow-y-auto max-h-[calc(100vh-2rem)] w-max min-w-[min(32rem,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] sm:max-w-[calc(100vw-4rem)]"
        onClick={e => e.stopPropagation()}
      >
        <DialogDescription className="sr-only">
          {t('Apply {summary} to similar charges', { summary: followUp.summary })}
        </DialogDescription>
        <ErrorBoundary fallback={<div>{t('Error fetching similar charges')}</div>}>
          {fetching || !data ? (
            error ? (
              <div>{t('Error fetching similar charges')}</div>
            ) : (
              <AccounterLoader />
            )
          ) : (
            <ChargeRefreshScope scope={followUp.refreshScope}>
              <RelayProvider>
                <SimilarChargesTable
                  data={data.similarCharges}
                  tagIds={tagIds}
                  description={description}
                  onOpenChange={onTableOpenChange}
                />
              </RelayProvider>
              <p className="text-sm text-gray-600">
                {t(
                  'Apply {summary} to the selected charges too. Closing this keeps it in Follow-ups (the bell).',
                  { summary: followUp.summary },
                )}
              </p>
            </ChargeRefreshScope>
          )}
        </ErrorBoundary>
      </DialogContent>
    </Dialog>
  );
}
