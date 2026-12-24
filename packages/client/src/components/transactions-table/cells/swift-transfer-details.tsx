import { useState, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { formatTimelessDate } from '../../../helpers/dates.js';
import { formatSwiftAmount, readSwiftValueDateAndAmount } from '../../../helpers/swift-amounts.js';
import { t } from '../../../i18n/index.js';
import type { SwiftTransferDetailsQuery } from '../../../relay/__generated__/SwiftTransferDetailsQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { AccounterSpinner } from '../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../ui/alert.js';
import { Button } from '../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../ui/dialog.js';

const swiftTransferDetailsQuery = graphql`
  query SwiftTransferDetailsQuery($transactionIds: [UUID!]!) {
    transactionsByIDs(transactionIDs: $transactionIds) {
      id
      swiftStatus {
        state
        description
      }
      swiftTransfer {
        partyName
        orderingCustomerName
        sendersReference
        bankOperationCode
        instructionCode
        valueDateAndAmount
        instructedAmount
        exchangeRate
        orderingCustomer
        orderingInstitution
        sendersCorrespondent
        receiversCorrespondent
        accountWithInstitution
        beneficiaryCustomer
        remittanceInformation
        detailsOfCharges
        sendersCharges
        senderToReceiverInformation
        regulatoryReporting
      }
    }
  }
`;

/** Who pays the banks' charges. The code stays in the text: it is what the bank's own form says. */
function detailsOfCharges(code: string | null | undefined): string | null | undefined {
  switch (code) {
    case 'OUR':
      return t('Paid by the sender (OUR)');
    case 'SHA':
      return t('Shared (SHA)');
    case 'BEN':
      return t('Paid by the beneficiary (BEN)');
    default:
      return code;
  }
}

function SwiftFields({ transactionId }: { transactionId: string }): ReactElement {
  const [{ data, fetching, error }] = useSectionQuery<SwiftTransferDetailsQuery>(
    swiftTransferDetailsQuery,
    { transactionIds: [transactionId] },
  );

  if (fetching) {
    return (
      <div className="flex justify-center py-8">
        <AccounterSpinner />
      </div>
    );
  }
  const transaction = data?.transactionsByIDs[0];
  const transfer = transaction?.swiftTransfer;
  if (error || !transfer) {
    return (
      <Alert variant="destructive">
        <AlertTitle>{t('The SWIFT details could not be loaded')}</AlertTitle>
        {error && <AlertDescription>{error.message}</AlertDescription>}
      </Alert>
    );
  }

  const settled = transfer.valueDateAndAmount
    ? readSwiftValueDateAndAmount(transfer.valueDateAndAmount)
    : null;
  const fields: { tag?: string; label: string; value: string | null | undefined }[] = [
    { label: t('Bank status'), value: transaction.swiftStatus?.description },
    // The names repeat the first line of the sender: shown when the message has no sender field.
    {
      label: t('Sender'),
      tag: transfer.orderingCustomer ? '50' : undefined,
      value: transfer.orderingCustomer ?? transfer.orderingCustomerName ?? transfer.partyName,
    },
    { tag: '20', label: t("Sender's reference"), value: transfer.sendersReference },
    {
      tag: '33B',
      label: t('Ordered amount'),
      value: transfer.instructedAmount && formatSwiftAmount(transfer.instructedAmount),
    },
    { tag: '32A', label: t('Settled amount'), value: settled?.amount },
    {
      tag: '32A',
      label: t('Value date'),
      value: settled?.valueDate && formatTimelessDate(settled.valueDate),
    },
    { tag: '36', label: t('Exchange rate'), value: transfer.exchangeRate },
    { tag: '70', label: t('Payment details'), value: transfer.remittanceInformation },
    { tag: '71A', label: t('Bank charges'), value: detailsOfCharges(transfer.detailsOfCharges) },
    {
      tag: '71F',
      label: t('Charges taken on the way'),
      value: transfer.sendersCharges && formatSwiftAmount(transfer.sendersCharges),
    },
    { tag: '52', label: t("Sender's bank"), value: transfer.orderingInstitution },
    { tag: '53', label: t("Sender's correspondent bank"), value: transfer.sendersCorrespondent },
    {
      tag: '54',
      label: t("Receiver's correspondent bank"),
      value: transfer.receiversCorrespondent,
    },
    { tag: '57', label: t("Beneficiary's bank"), value: transfer.accountWithInstitution },
    { tag: '59', label: t('Beneficiary'), value: transfer.beneficiaryCustomer },
    { tag: '72', label: t('Notes between the banks'), value: transfer.senderToReceiverInformation },
    { tag: '77B', label: t('Regulatory reporting'), value: transfer.regulatoryReporting },
    { tag: '23B', label: t('Operation code'), value: transfer.bankOperationCode },
    { tag: '23E', label: t('Instruction code'), value: transfer.instructionCode },
  ];

  return (
    <dl className="grid grid-cols-1 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
      {fields
        .filter(field => field.value)
        .map(({ tag, label, value }) => (
          <div key={label} className="contents">
            <dt className="text-gray-500">
              {label} {tag && <bdi className="text-xs text-gray-400">{tag}</bdi>}
            </dt>
            <dd className="wrap-break-word whitespace-pre-wrap sm:col-span-2">
              <bdi>{value}</bdi>
            </dd>
          </div>
        ))}
    </dl>
  );
}

/**
 * Opens the SWIFT message of the foreign transfer a transaction came from. The message is loaded
 * when the dialog opens, so a table of transactions does not fetch any.
 */
export function SwiftTransferDetailsButton({
  transactionId,
}: {
  transactionId: string;
}): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="ms-2 h-6 px-2 text-xs text-gray-700"
          title={t('Show the SWIFT details')}
          aria-label={t('Show the SWIFT details')}
        >
          SWIFT
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-screen overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('SWIFT transfer details')}</DialogTitle>
          <DialogDescription>
            {t('The transfer message as the bank received it, with the number of each field.')}
          </DialogDescription>
        </DialogHeader>
        {open && <SwiftFields transactionId={transactionId} />}
      </DialogContent>
    </Dialog>
  );
}
