import { useState } from 'react';
import { graphql } from 'react-relay';
import { toast } from 'sonner';
import { dayAfter, formatMonthYear, type TimelessDateString } from '../helpers/dates.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { serverText } from '../i18n/server-text.js';
import type { UseNetsuiteExpensesChargeMutation } from '../relay/__generated__/UseNetsuiteExpensesChargeMutation.graphql.js';
import type { UseNetsuiteExpensesImportMutation } from '../relay/__generated__/UseNetsuiteExpensesImportMutation.graphql.js';
import type { UseNetsuiteExpensesRefreshMutation } from '../relay/__generated__/UseNetsuiteExpensesRefreshMutation.graphql.js';
import type { UseNetsuiteExpensesRemoveMutation } from '../relay/__generated__/UseNetsuiteExpensesRemoveMutation.graphql.js';
import type { UseNetsuiteExpensesResendMutation } from '../relay/__generated__/UseNetsuiteExpensesResendMutation.graphql.js';
import type { UseNetsuiteExpensesSendExcessMutation } from '../relay/__generated__/UseNetsuiteExpensesSendExcessMutation.graphql.js';
import type { UseNetsuiteExpensesSendMutation } from '../relay/__generated__/UseNetsuiteExpensesSendMutation.graphql.js';
import type { UseNetsuiteExpensesSetTaxCodeMutation } from '../relay/__generated__/UseNetsuiteExpensesSetTaxCodeMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { showSuccessToast, useApiMutation, type SuccessToast } from './use-api-mutation.js';

/** Expenses on their way to NetSuite and back. */

const DEDUPE = { windowMs: MUTATION_DEDUPE_WINDOW_MS };

type SentDocument = {
  readonly id: string;
  readonly syncState: string;
  readonly error: string | null | undefined;
};

function isWaiting({ syncState }: SentDocument): boolean {
  return syncState === 'PENDING';
}

/** What came of sending: NetSuite can take one document and refuse the next. */
function sentToast(documents: readonly SentDocument[]): SuccessToast {
  const failed = documents.filter(({ syncState }) => syncState === 'FAILED');
  if (failed.length > 0) {
    const [{ error }] = failed;
    return {
      variant: failed.length === documents.length ? 'error' : 'warning',
      title:
        failed.length === documents.length
          ? t('NetSuite did not take it')
          : t('NetSuite took only some of them'),
      description: error ? serverText(error) : undefined,
      closeButton: true,
      duration: 100_000,
    };
  }
  if (documents.some(isWaiting)) {
    return {
      variant: 'warning',
      ...(documents.length === 1
        ? {
            title: t('It is not in NetSuite yet'),
            description: t('Somebody else is sending it at this moment. Look again in a minute.'),
          }
        : {
            title: t('Not all of them are in NetSuite yet'),
            description: t(
              'Somebody else is sending the rest at this moment. Look again in a minute.',
            ),
          }),
    };
  }
  return {
    description:
      documents.length === 1
        ? t('Sent to NetSuite as one record')
        : t('Sent to NetSuite as {count} records', { count: documents.length }),
  };
}

const resendMutation: MutationNode<UseNetsuiteExpensesResendMutation> = graphql`
  mutation UseNetsuiteExpensesResendMutation($id: UUID!) {
    resendNetSuiteDocument(id: $id) {
      id
      number
      syncState
      error
    }
  }
`;

/**
 * The server takes a long list in parts. This sends what it left waiting, two at a time, in the
 * notification of the list, and says there what came of all of it.
 */
function useSendTheRest(): {
  fetching: boolean;
  sendTheRest: (documents: readonly SentDocument[], notificationId: string) => Promise<boolean>;
} {
  const [sending, setSending] = useState(false);
  const { execute } = useApiMutation({
    mutation: resendMutation,
    notificationId: ({ id }) => `resendNetSuiteDocument-${id}`,
    loadingMessage: t('Sending to NetSuite'),
    errorMessage: t('Could not send it to NetSuite'),
    select: data => data.resendNetSuiteDocument,
    successToast: false,
  });

  async function sendTheRest(
    documents: readonly SentDocument[],
    notificationId: string,
  ): Promise<boolean> {
    const latest = new Map(documents.map(document => [document.id, document]));
    const waiting = documents.filter(isWaiting);
    const queue = waiting.values();
    let left = waiting.length;
    let isBroken = false;
    const showProgress = () =>
      toast.loading(t('Sending to NetSuite'), {
        id: notificationId,
        description: t('{done} of {total} are there', {
          done: documents.length - left,
          total: documents.length,
        }),
      });

    setSending(true);
    try {
      await Promise.all(
        [1, 2].map(async () => {
          for (const { id } of queue) {
            if (isBroken) {
              return;
            }
            showProgress();
            const document = await execute({ id }, { notificationId });
            if (!document) {
              isBroken = true;
              return;
            }
            latest.set(id, document);
            if (!isWaiting(document)) {
              left -= 1;
            }
          }
        }),
      );
    } finally {
      setSending(false);
    }
    if (!isBroken) {
      showSuccessToast(notificationId, sentToast([...latest.values()]));
    }
    return !isBroken;
  }

  return { fetching: sending, sendTheRest };
}

const sendMutation: MutationNode<UseNetsuiteExpensesSendMutation> = graphql`
  mutation UseNetsuiteExpensesSendMutation($expenseIds: [UUID!]!, $date: TimelessDate) {
    sendExpensesToNetSuite(expenseIds: $expenseIds, date: $date) {
      id
      number
      syncState
      error
    }
  }
`;

export function useSendExpensesToNetSuite(): {
  fetching: boolean;
  sendExpensesToNetSuite: (variables: {
    expenseIds: readonly string[];
    date: TimelessDateString | null;
  }) => Promise<boolean>;
} {
  const { fetching: continuing, sendTheRest } = useSendTheRest();
  const { fetching, execute } = useApiMutation({
    mutation: sendMutation,
    notificationId: 'sendExpensesToNetSuite',
    loadingMessage: t('Sending to NetSuite'),
    errorMessage: t('Could not send the expenses to NetSuite'),
    select: data => data.sendExpensesToNetSuite,
    successToast: false,
    dedupe: DEDUPE,
  });
  return {
    fetching: fetching || continuing,
    sendExpensesToNetSuite: async variables => {
      const documents = await execute(variables);
      return !!documents && sendTheRest(documents, 'sendExpensesToNetSuite');
    },
  };
}

const sendExcessMutation: MutationNode<UseNetsuiteExpensesSendExcessMutation> = graphql`
  mutation UseNetsuiteExpensesSendExcessMutation($businessTripId: UUID!) {
    sendExcessExpensesToNetSuite(businessTripId: $businessTripId) {
      id
      number
      syncState
      error
    }
  }
`;

/** Moves what is above the tax ceilings of a trip to its own account in NetSuite. */
export function useSendExcessToNetSuite(): {
  fetching: boolean;
  sendExcessToNetSuite: (businessTripId: string) => Promise<boolean>;
} {
  const { fetching: continuing, sendTheRest } = useSendTheRest();
  const { fetching, execute } = useApiMutation({
    mutation: sendExcessMutation,
    notificationId: variables => `sendExcess-${variables.businessTripId}`,
    loadingMessage: t('Sending the excess expenses to NetSuite'),
    errorMessage: t('Could not send the excess expenses to NetSuite'),
    select: data => data.sendExcessExpensesToNetSuite,
    successToast: documents =>
      documents.length === 0 && {
        variant: 'info',
        title: t('Nothing to send'),
        description: t('This trip has no expenses above the tax ceilings'),
      },
    dedupe: DEDUPE,
  });
  return {
    fetching: fetching || continuing,
    sendExcessToNetSuite: async businessTripId => {
      const documents = await execute({ businessTripId });
      return (
        !!documents &&
        (documents.length === 0 || sendTheRest(documents, `sendExcess-${businessTripId}`))
      );
    },
  };
}

const chargeMutation: MutationNode<UseNetsuiteExpensesChargeMutation> = graphql`
  mutation UseNetsuiteExpensesChargeMutation(
    $businessTripId: UUID!
    $subsidiaryId: ID!
    $employeeIds: [UUID!]
  ) {
    chargeBusinessTripToCompany(
      businessTripId: $businessTripId
      subsidiaryId: $subsidiaryId
      employeeIds: $employeeIds
    ) {
      id
      number
      syncState
      error
    }
  }
`;

/** Moves what a trip cost to the books of another company of the group. */
export function useChargeTripToCompany(): {
  fetching: boolean;
  chargeTripToCompany: (variables: {
    businessTripId: string;
    subsidiaryId: string;
    /** Those on the trip whose costs go to the company */
    employeeIds: readonly string[];
  }) => Promise<boolean>;
} {
  const { fetching: continuing, sendTheRest } = useSendTheRest();
  const { fetching, execute } = useApiMutation({
    mutation: chargeMutation,
    notificationId: variables => `chargeTrip-${variables.businessTripId}`,
    loadingMessage: t('Charging the company in NetSuite'),
    errorMessage: t('Could not charge the company in NetSuite'),
    select: data => data.chargeBusinessTripToCompany,
    successToast: documents =>
      documents.length === 0 && {
        variant: 'info',
        title: t('Nothing to charge'),
        description: t('This trip has no costs in NetSuite yet'),
      },
    dedupe: DEDUPE,
  });
  return {
    fetching: fetching || continuing,
    chargeTripToCompany: async variables => {
      const documents = await execute(variables);
      return (
        !!documents &&
        (documents.length === 0 || sendTheRest(documents, `chargeTrip-${variables.businessTripId}`))
      );
    },
  };
}

export function useResendNetSuiteDocument(): {
  fetching: boolean;
  resendNetSuiteDocument: (id: string) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: resendMutation,
    notificationId: variables => `resendNetSuiteDocument-${variables.id}`,
    loadingMessage: t('Sending to NetSuite'),
    errorMessage: t('Could not send it to NetSuite'),
    select: data => data.resendNetSuiteDocument,
    successToast: document => sentToast([document]),
  });
  return { fetching, resendNetSuiteDocument: async id => !!(await execute({ id })) };
}

const refreshMutation: MutationNode<UseNetsuiteExpensesRefreshMutation> = graphql`
  mutation UseNetsuiteExpensesRefreshMutation {
    refreshNetSuiteDocuments {
      updated
      paid
      gone
    }
  }
`;

/** Asks NetSuite what was approved, paid or deleted there. */
export function useRefreshNetSuiteDocuments(): {
  fetching: boolean;
  refreshNetSuiteDocuments: () => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: refreshMutation,
    notificationId: 'refreshNetSuiteDocuments',
    loadingMessage: t('Asking NetSuite'),
    errorMessage: t('Could not read the state of the records in NetSuite'),
    select: data => data.refreshNetSuiteDocuments,
    successToast: ({ paid, gone }) =>
      gone > 0
        ? {
            variant: 'warning',
            title: t('Records were deleted in NetSuite'),
            description:
              gone === 1
                ? t(
                    '1 record is no longer there. Send its expenses again, or remove it from the list.',
                  )
                : t(
                    '{count} records are no longer there. Send their expenses again, or remove them from the list.',
                    { count: gone },
                  ),
          }
        : {
            description:
              paid === 0
                ? t('Up to date with NetSuite')
                : paid === 1
                  ? t('Up to date with NetSuite: 1 record was paid')
                  : t('Up to date with NetSuite: {count} records were paid', { count: paid }),
          },
  });
  return { fetching, refreshNetSuiteDocuments: async () => !!(await execute({})) };
}

const removeMutation: MutationNode<UseNetsuiteExpensesRemoveMutation> = graphql`
  mutation UseNetsuiteExpensesRemoveMutation($id: UUID!) {
    removeNetSuiteDocument(id: $id)
  }
`;

export function useRemoveNetSuiteDocument(): {
  fetching: boolean;
  removeNetSuiteDocument: (id: string) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: removeMutation,
    notificationId: variables => `removeNetSuiteDocument-${variables.id}`,
    loadingMessage: t('Removing the record'),
    errorMessage: t('Could not remove the record'),
    select: data => data.removeNetSuiteDocument,
    successToast: { description: t('The record was removed') },
  });
  return { fetching, removeNetSuiteDocument: async id => (await execute({ id })) ?? false };
}

const setTaxCodeMutation: MutationNode<UseNetsuiteExpensesSetTaxCodeMutation> = graphql`
  mutation UseNetsuiteExpensesSetTaxCodeMutation($expenseIds: [UUID!]!, $taxCodeId: ID) {
    setExpenseTaxCode(expenseIds: $expenseIds, taxCodeId: $taxCodeId) {
      id
    }
  }
`;

export function useSetExpenseTaxCode(): {
  fetching: boolean;
  setExpenseTaxCode: (variables: {
    expenseIds: readonly string[];
    taxCodeId: string | null;
  }) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: setTaxCodeMutation,
    notificationId: 'setExpenseTaxCode',
    loadingMessage: t('Saving the tax code'),
    errorMessage: t('Could not save the tax code'),
    select: () => true,
    successToast: { description: t('The tax code was saved') },
  });
  return { fetching, setExpenseTaxCode: async variables => (await execute(variables)) ?? false };
}

const importMutation: MutationNode<UseNetsuiteExpensesImportMutation> = graphql`
  mutation UseNetsuiteExpensesImportMutation($fromDate: TimelessDate!, $toDate: TimelessDate!) {
    importNetSuiteExpenses(fromDate: $fromDate, toDate: $toDate) {
      id
      businessTripIds
      businessTripsCreated
      employeesCreated
      expensesCreated
      companyCostsCreated
      skippedLines {
        id
        documentNumber
        line
        reason
        detail
      }
    }
  }
`;

export type NetSuiteImportResult =
  UseNetsuiteExpensesImportMutation['response']['importNetSuiteExpenses'];

type DateRange = { fromDate: TimelessDateString; toDate: TimelessDateString };

/** The months of a range, the first and the last one as far as the range goes. */
export function monthsOf({ fromDate, toDate }: DateRange): DateRange[] {
  const months: DateRange[] = [];
  for (let start = fromDate; start <= toDate;) {
    const [year, month] = start.split('-').map(Number);
    const end = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10) as TimelessDateString;
    months.push({ fromDate: start, toDate: end < toDate ? end : toDate });
    start = dayAfter(end);
  }
  return months;
}

/** What several imports did together. */
export function addUpImports(imports: readonly NetSuiteImportResult[]): NetSuiteImportResult {
  const sum = (count: (part: NetSuiteImportResult) => number) =>
    imports.reduce((total, part) => total + count(part), 0);
  return {
    ...imports[0],
    businessTripIds: [...new Set(imports.flatMap(part => part.businessTripIds))],
    businessTripsCreated: sum(part => part.businessTripsCreated),
    employeesCreated: sum(part => part.employeesCreated),
    expensesCreated: sum(part => part.expensesCreated),
    companyCostsCreated: sum(part => part.companyCostsCreated),
    skippedLines: imports.flatMap(part => part.skippedLines),
  };
}

/**
 * Brings expenses in a month at a time, since NetSuite takes half a second for every report. A month
 * that fails says so and stops it; those before it stay.
 */
export function useImportNetSuiteExpenses(): {
  fetching: boolean;
  importNetSuiteExpenses: (range: DateRange) => Promise<NetSuiteImportResult | null>;
} {
  const [importing, setImporting] = useState(false);
  const { execute } = useApiMutation({
    mutation: importMutation,
    notificationId: 'importNetSuiteExpenses',
    loadingMessage: ({ fromDate }) =>
      t('Bringing expenses from NetSuite: {month}', {
        month: formatMonthYear(new Date(`${fromDate}T12:00:00`), 'long'),
      }),
    errorMessage: t('Could not bring the expenses from NetSuite'),
    select: data => data.importNetSuiteExpenses,
    successToast: false,
    dedupe: DEDUPE,
  });

  async function importNetSuiteExpenses(range: DateRange): Promise<NetSuiteImportResult | null> {
    const months = monthsOf(range);
    const imports: NetSuiteImportResult[] = [];
    setImporting(true);
    try {
      // the server says what is wrong with a range that has no month
      for (const month of months.length > 0 ? months : [range]) {
        const answer = await execute(month);
        if (!answer) {
          return null;
        }
        imports.push(answer);
      }
    } finally {
      setImporting(false);
    }
    const all = addUpImports(imports);
    showSuccessToast('importNetSuiteExpenses', {
      description:
        all.expensesCreated + all.companyCostsCreated === 0
          ? t('Nothing new in NetSuite for these dates')
          : t('New from NetSuite: {expenses} expenses of employees and {costs} costs of trips', {
              expenses: all.expensesCreated,
              costs: all.companyCostsCreated,
            }),
    });
    return all;
  }

  return { fetching: importing, importNetSuiteExpenses };
}
