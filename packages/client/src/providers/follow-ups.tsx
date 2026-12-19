import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { toast } from 'sonner';
import { useClient } from 'urql';
import { t } from '../i18n/index.js';
import { useChargeRefreshScope, type ChargeRefreshContextValue } from './charge-refresh.js';

// Follow-ups: things the app offers to do next that need not be decided on the spot.
//
// Accepting a suggestion (tags, a description) used to open a full-screen "apply to similar
// charges" dialog straight away. It had to be answered there and then, and a stray click outside it
// lost the offer for good. Now the offer is checked in the background, announced by a toast with a
// Review button, and kept in the Follow-ups inbox (the bell in the header) until it is applied or
// dismissed, so it can be picked up after the work at hand is done.

export type SimilarChargesFollowUp = {
  id: string;
  kind: 'similar-charges';
  createdAt: number;
  /** The charge whose tags or description were just set. */
  chargeId: string;
  tagIds?: { id: string }[];
  description?: string;
  /** Offer charges that already have other values (the edit form), not only those missing them. */
  showChargesWithExistingSuggestions: boolean;
  /** What was applied, in words: "Tags: Office, Software". */
  summary: string;
  /** How many similar charges the check found when the offer was made. */
  count: number;
  /** The charge rows that were on screen when the offer was made, refreshed after an approval. */
  refreshScope: ChargeRefreshContextValue;
};

export type FollowUp = SimilarChargesFollowUp;

export type OfferSimilarChargesInput = {
  chargeId: string;
  tagIds?: { id: string }[];
  description?: string;
  showChargesWithExistingSuggestions?: boolean;
  summary: string;
};

type FollowUpsContextValue = {
  followUps: FollowUp[];
  /**
   * Checks for similar charges in the background and, if any, adds a follow-up for them. Use
   * `useOfferSimilarCharges`, which passes the caller's charge-refresh scope.
   */
  offer: (
    input: OfferSimilarChargesInput,
    refreshScope: ChargeRefreshContextValue,
  ) => Promise<void>;
  /** Opens a follow-up's review. */
  review: (id: string) => void;
  /** Drops a follow-up without acting on it. */
  dismiss: (id: string) => void;
  dismissAll: () => void;
};

// The provider sits at the root of the app, so whatever it imports statically is in the first
// bundle every screen loads. The review dialog (and the similar-charges table and the query behind
// it) is needed only after a suggestion is accepted, so it is loaded then.
const loadFollowUpDialog = () =>
  import('../components/common/modals/similar-charges/similar-charges-follow-up-dialog.js');
const SimilarChargesFollowUpDialog = lazy(() =>
  loadFollowUpDialog().then(module => ({ default: module.SimilarChargesFollowUpDialog })),
);

const FollowUpsContext = createContext<FollowUpsContextValue | null>(null);

const MAX_FOLLOW_UPS = 50;

let nextId = 0;

function criteriaKey(item: {
  chargeId: string;
  tagIds?: { id: string }[];
  description?: string;
}): string {
  return JSON.stringify([
    item.chargeId,
    item.tagIds?.map(tag => tag.id).sort() ?? null,
    item.description ?? null,
  ]);
}

export function FollowUpsProvider({ children }: { children: ReactNode }): ReactElement {
  const client = useClient();
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);
  const [reviewingId, setReviewingId] = useState<string | null>(null);

  const dismiss = useCallback((id: string) => {
    setFollowUps(current => current.filter(item => item.id !== id));
    setReviewingId(current => (current === id ? null : current));
  }, []);

  const dismissAll = useCallback(() => {
    setFollowUps([]);
    setReviewingId(null);
  }, []);

  // An id that is no longer in the list (dismissed since its toast was shown) opens nothing: the
  // dialog is rendered only for a follow-up that is found.
  const review = useCallback((id: string) => setReviewingId(id), []);

  const offer = useCallback(
    async (input: OfferSimilarChargesInput, refreshScope: ChargeRefreshContextValue) => {
      const hasCriteria = !!input.tagIds?.length || !!input.description;
      if (!hasCriteria) {
        return;
      }
      const showExisting = input.showChargesWithExistingSuggestions ?? false;
      const { countSimilarCharges } = await loadFollowUpDialog();
      const count = await countSimilarCharges(client, {
        chargeId: input.chargeId,
        tagIds: input.tagIds,
        description: input.description,
        showChargesWithExistingSuggestions: showExisting,
      });
      if (count === 0) {
        return;
      }
      nextId += 1;
      const item: SimilarChargesFollowUp = {
        id: `follow-up-${nextId}`,
        kind: 'similar-charges',
        createdAt: Date.now(),
        chargeId: input.chargeId,
        tagIds: input.tagIds,
        description: input.description,
        showChargesWithExistingSuggestions: showExisting,
        summary: input.summary,
        count,
        refreshScope,
      };
      const key = criteriaKey(item);
      // The same offer again replaces the older one rather than piling up.
      setFollowUps(current =>
        [item, ...current.filter(existing => criteriaKey(existing) !== key)].slice(
          0,
          MAX_FOLLOW_UPS,
        ),
      );
      toast(
        count === 1
          ? t('1 similar charge could get the same')
          : t('{count} similar charges could get the same', { count }),
        {
          id: item.id,
          description: t('{summary}. Kept in Follow-ups (the bell) until you decide.', {
            summary: input.summary,
          }),
          action: { label: t('Review'), onClick: () => setReviewingId(item.id) },
          duration: 10_000,
        },
      );
    },
    [client],
  );

  const value = useMemo<FollowUpsContextValue>(
    () => ({
      followUps,
      offer,
      review,
      dismiss,
      dismissAll,
    }),
    [followUps, offer, review, dismiss, dismissAll],
  );

  const reviewing = followUps.find(item => item.id === reviewingId) ?? null;

  return (
    <FollowUpsContext.Provider value={value}>
      {children}
      {reviewing && (
        <Suspense fallback={null}>
          <SimilarChargesFollowUpDialog
            key={reviewing.id}
            followUp={reviewing}
            onClose={() => setReviewingId(null)}
            onResolved={() => dismiss(reviewing.id)}
          />
        </Suspense>
      )}
    </FollowUpsContext.Provider>
  );
}

const NO_FOLLOW_UPS: FollowUpsContextValue = {
  followUps: [],
  offer: async () => void 0,
  review: () => void 0,
  dismiss: () => void 0,
  dismissAll: () => void 0,
};

/** The follow-ups inbox. Outside a `FollowUpsProvider` it is empty and offers are dropped. */
export function useFollowUps(): FollowUpsContextValue {
  return useContext(FollowUpsContext) ?? NO_FOLLOW_UPS;
}

/**
 * Offers to apply what was just set on a charge to its similar charges, as a follow-up. Charge
 * rows on screen where it is called are refreshed after the offer is approved.
 */
export function useOfferSimilarCharges(): (input: OfferSimilarChargesInput) => Promise<void> {
  const { offer } = useFollowUps();
  const refreshScope = useChargeRefreshScope();
  return useCallback(input => offer(input, refreshScope), [offer, refreshScope]);
}
