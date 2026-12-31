import { useCallback, useContext, useMemo, type ReactElement } from 'react';
import { Currency, DocumentType } from '../../../gql/graphql.js';
import { useUpdateDocument } from '../../../hooks/use-update-document.js';
import { t } from '../../../i18n/index.js';
import { UserContext, type UserInfo } from '../../../providers/user-context.js';
import { ConfirmMiniButton } from '../../common/index.js';
import { Indicator } from '../../ui/indicator.js';
import type { DocumentsTableRowType } from '../columns.js';

type Props = {
  document: DocumentsTableRowType;
};

type Party = NonNullable<Extract<DocumentsTableRowType, { creditor?: unknown }>['creditor']>;

/** The businesses the user acts for: a document's owner side is one of them. */
function getOwnBusinessIds(context: UserInfo['context'] | undefined): Set<string> {
  const ids = new Set<string>();
  if (!context) {
    return ids;
  }
  if (context.adminBusinessId) {
    ids.add(context.adminBusinessId);
  }
  for (const id of context.activeReadScope) {
    ids.add(id);
  }
  for (const membership of context.memberships) {
    ids.add(membership.businessId);
  }
  return ids;
}

/**
 * Whether the document's stored counterparty is a business located outside the user's locality.
 * Only a stored creditor/debtor counts (not a suggested one), and only a business, which has a
 * country.
 */
export function hasForeignCounterparty(
  document: DocumentsTableRowType,
  ownBusinessIds: Set<string>,
  locality: string | undefined,
): boolean {
  if (!locality) {
    return false;
  }
  const parties = [
    'creditor' in document ? document.creditor : undefined,
    'debtor' in document ? document.debtor : undefined,
  ].filter((party): party is Party => !!party?.id);
  const counterparties = parties.filter(party => !ownBusinessIds.has(party.id));
  if (counterparties.length !== 1) {
    // no counterparty set, or we cannot tell which side is the owner
    return false;
  }
  const [counterparty] = counterparties;
  const countryCode = 'country' in counterparty ? counterparty.country?.code : undefined;
  return !!countryCode && countryCode !== locality;
}

export const Vat = ({ document }: Props): ReactElement => {
  const vat = 'vat' in document ? document.vat : undefined;

  const { userContext } = useContext(UserContext);
  const context = userContext?.context;

  const shouldHaveVat = DocumentType.Other !== document.documentType;
  const isMissingVat = shouldHaveVat && vat?.formatted == null;

  const currency = useMemo((): Currency | undefined => {
    if ('amount' in document && document.amount?.currency) {
      return document.amount.currency;
    }
    if ('missingInfoSuggestions' in document && document.missingInfoSuggestions?.amount?.currency) {
      return document.missingInfoSuggestions.amount.currency;
    }
    return (context?.defaultLocalCurrency as Currency | undefined) || undefined;
  }, [document, context?.defaultLocalCurrency]);

  const suggestZeroVat = useMemo(
    () =>
      isMissingVat &&
      !!currency &&
      hasForeignCounterparty(document, getOwnBusinessIds(context), context?.locality),
    [isMissingVat, currency, document, context],
  );

  // the VAT calculated from the amount, for an invoice of a local business
  const suggestedVat =
    isMissingVat && 'missingInfoSuggestions' in document
      ? (document.missingInfoSuggestions?.vat ?? undefined)
      : undefined;

  const { updateDocument, fetching } = useUpdateDocument();

  const setVat = useCallback(
    (raw: number, vatCurrency: Currency | undefined) => {
      if (!vatCurrency) {
        return;
      }
      updateDocument({
        documentId: document.id,
        fields: {
          vat: {
            raw,
            currency: vatCurrency,
          },
        },
      }).then(document.onUpdate);
    },
    [document.id, document.onUpdate, updateDocument],
  );

  const hasSuggestion = suggestZeroVat || !!suggestedVat;
  const shown = suggestZeroVat ? { raw: 0, formatted: '0' } : (vat ?? suggestedVat);

  return (
    <div className="flex flex-wrap">
      <div className="flex flex-col justify-center">
        <Indicator inline size={12} disabled={!isMissingVat} color="red">
          <div
            className={hasSuggestion ? 'bg-yellow-400' : undefined}
            style={{
              color: Number(shown?.raw) > 0 ? 'green' : 'red',
              whiteSpace: 'nowrap',
            }}
          >
            <bdi dir="ltr">{shown?.formatted}</bdi>
          </div>
        </Indicator>
      </div>
      {suggestZeroVat ? (
        <ConfirmMiniButton
          onClick={() => setVat(0, currency)}
          disabled={fetching}
          title={t('Foreign counterparty: set VAT to 0')}
        />
      ) : (
        suggestedVat && (
          <ConfirmMiniButton
            onClick={() => setVat(suggestedVat.raw, suggestedVat.currency)}
            disabled={fetching}
            title={t('Local business: set the VAT calculated from the amount')}
          />
        )
      )}
    </div>
  );
};
