import { useCallback, type ReactElement } from 'react';
import { format } from 'date-fns';
import { graphql } from 'react-relay';
import { toast } from 'sonner';
import { t } from '../../i18n/index.js';
import type { DownloadChargesCsvQuery } from '../../relay/__generated__/DownloadChargesCsvQuery.graphql.js';
import type { OnErrors } from '../../relay/network.js';
import { fetchSectionQuery } from '../../relay/section-query.js';
import { DownloadCSVButton } from '../common/index.js';
import { convertChargesToCsv, type ChargesForCsv } from './charges-csv.js';

const query = graphql`
  query DownloadChargesCsvQuery($chargeIDs: [UUID!]!) {
    chargesByIDs(chargeIDs: $chargeIDs) {
      id
      __typename
      minEventDate
      minDebitDate
      minDocumentsDate
      totalAmount {
        raw
        currency
      }
      vat {
        raw
      }
      counterparty {
        id
        name
      }
      userDescription
      tags {
        id
        name
      }
      taxCategory {
        id
        name
      }
      accountantApproval
      validationData {
        isValid
        missingInfo
      }
      missingInfoSuggestions {
        description
        tags {
          id
          name
        }
      }
      metadata {
        transactionsCount
        documentsCount
        invoicesCount
        receiptsCount
        ledgerCount
        miscExpensesCount
        openDocuments
        invalidLedger
      }
      ledger {
        balance {
          isBalanced
        }
        validate {
          isValid
          errors
        }
      }
      transactions {
        id
        ...sharedFragments_TransactionForTransactionsTableFields @relay(mask: false)
      }
      additionalDocuments {
        id
        ...sharedFragments_TableDocumentsRowFields @relay(mask: false)
      }
      ... on BusinessTripCharge {
        businessTrip {
          id
          name
        }
      }
      ... on CreditcardBankCharge {
        validCreditCardAmount
      }
    }
  }
`;

/**
 * The charges, complete, or a rejection. Relay hands over what arrived when only a part of the
 * answer failed: a file made of that would lack rows or values with nothing in it to say so.
 */
async function fetchChargesForCsv(chargeIDs: string[]): Promise<ChargesForCsv> {
  const errors: string[] = [];
  const onErrors: OnErrors = failed => errors.push(...failed.map(error => error.message));
  const { chargesByIDs } = await fetchSectionQuery<DownloadChargesCsvQuery>(
    query,
    { chargeIDs },
    { metadata: { quiet: true, onErrors } },
  );
  if (errors.length > 0) {
    throw new Error(errors[0]);
  }
  return chargesByIDs;
}

interface Props {
  /** Charge ids to export. Typically the table's selected rows, or all rows when none selected. */
  chargeIds: string[];
  /** Optional business name, mixed into the generated file name. */
  businessName?: string;
}

export const DownloadChargesCsv = ({ chargeIds, businessName }: Props): ReactElement => {
  const createFileVariables = useCallback(async () => {
    const fileName = `${businessName ? `business_${businessName}_` : ''}charges_${format(new Date(), 'yyyy-MM-dd')}`;
    if (chargeIds.length === 0) {
      return { fileContent: '', fileName };
    }
    try {
      const charges = await fetchChargesForCsv(chargeIds);
      return { fileContent: convertChargesToCsv(charges), fileName };
    } catch (error) {
      toast.error(t('Error'), { description: t('Failed to fetch charges for CSV export') });
      throw error;
    }
  }, [chargeIds, businessName]);

  return (
    <DownloadCSVButton
      createFileVariables={createFileVariables}
      label={t('Download charges CSV')}
    />
  );
};
