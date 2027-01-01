import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { toast } from 'sonner';
import { ChargeLink } from '@/components/common/buttons/charge-link.js';
import { ROUTES } from '@/router/routes.js';
import { handleCommonErrors } from '../helpers/error-handling.js';
import {
  claimMutationCall,
  MUTATION_DEDUPE_WINDOW_MS,
  notifyDuplicateBlocked,
} from '../helpers/mutation-dedupe.js';
import type { ResponseError } from '../helpers/response-error.js';
import { t } from '../i18n/index.js';
import { serverText } from '../i18n/server-text.js';
import type { UseGenerateFinancialChargeGenerateBankDepositsRevaluationChargeMutation } from '../relay/__generated__/UseGenerateFinancialChargeGenerateBankDepositsRevaluationChargeMutation.graphql.js';
import type { UseGenerateFinancialChargeGenerateDepreciationChargeMutation } from '../relay/__generated__/UseGenerateFinancialChargeGenerateDepreciationChargeMutation.graphql.js';
import type { UseGenerateFinancialChargeGenerateRecoveryReserveChargeMutation } from '../relay/__generated__/UseGenerateFinancialChargeGenerateRecoveryReserveChargeMutation.graphql.js';
import type { UseGenerateFinancialChargeGenerateRevaluationChargeMutation } from '../relay/__generated__/UseGenerateFinancialChargeGenerateRevaluationChargeMutation.graphql.js';
import type { UseGenerateFinancialChargeGenerateSecuritiesFairValueChargeMutation } from '../relay/__generated__/UseGenerateFinancialChargeGenerateSecuritiesFairValueChargeMutation.graphql.js';
import type { UseGenerateFinancialChargeGenerateTaxExpensesChargeMutation } from '../relay/__generated__/UseGenerateFinancialChargeGenerateTaxExpensesChargeMutation.graphql.js';
import type { UseGenerateFinancialChargeGenerateVacationReserveChargeMutation } from '../relay/__generated__/UseGenerateFinancialChargeGenerateVacationReserveChargeMutation.graphql.js';
import { useMutation, type MutationNode } from '../relay/use-mutation.js';

const generateRevaluationChargeMutation: MutationNode<UseGenerateFinancialChargeGenerateRevaluationChargeMutation> = graphql`
  mutation UseGenerateFinancialChargeGenerateRevaluationChargeMutation(
    $ownerId: UUID!
    $date: TimelessDate!
  ) {
    generateRevaluationCharge(ownerId: $ownerId, date: $date) {
      id
      yearEndSlot {
        id
        status
        generatedWithErrors
        failureReasons
      }
    }
  }
`;

const generateBankDepositsRevaluationChargeMutation: MutationNode<UseGenerateFinancialChargeGenerateBankDepositsRevaluationChargeMutation> = graphql`
  mutation UseGenerateFinancialChargeGenerateBankDepositsRevaluationChargeMutation(
    $ownerId: UUID!
    $date: TimelessDate!
  ) {
    generateBankDepositsRevaluationCharge(ownerId: $ownerId, date: $date) {
      id
      yearEndSlot {
        id
        status
        generatedWithErrors
        failureReasons
      }
    }
  }
`;

const generateTaxExpensesChargeMutation: MutationNode<UseGenerateFinancialChargeGenerateTaxExpensesChargeMutation> = graphql`
  mutation UseGenerateFinancialChargeGenerateTaxExpensesChargeMutation(
    $ownerId: UUID!
    $date: TimelessDate!
  ) {
    generateTaxExpensesCharge(ownerId: $ownerId, year: $date) {
      id
      yearEndSlot {
        id
        status
        generatedWithErrors
        failureReasons
      }
    }
  }
`;

const generateDepreciationChargeMutation: MutationNode<UseGenerateFinancialChargeGenerateDepreciationChargeMutation> = graphql`
  mutation UseGenerateFinancialChargeGenerateDepreciationChargeMutation(
    $ownerId: UUID!
    $date: TimelessDate!
  ) {
    generateDepreciationCharge(ownerId: $ownerId, year: $date) {
      id
      yearEndSlot {
        id
        status
        generatedWithErrors
        failureReasons
      }
    }
  }
`;

const generateRecoveryReserveChargeMutation: MutationNode<UseGenerateFinancialChargeGenerateRecoveryReserveChargeMutation> = graphql`
  mutation UseGenerateFinancialChargeGenerateRecoveryReserveChargeMutation(
    $ownerId: UUID!
    $date: TimelessDate!
  ) {
    generateRecoveryReserveCharge(ownerId: $ownerId, year: $date) {
      id
      yearEndSlot {
        id
        status
        generatedWithErrors
        failureReasons
      }
    }
  }
`;

const generateVacationReserveChargeMutation: MutationNode<UseGenerateFinancialChargeGenerateVacationReserveChargeMutation> = graphql`
  mutation UseGenerateFinancialChargeGenerateVacationReserveChargeMutation(
    $ownerId: UUID!
    $date: TimelessDate!
  ) {
    generateVacationReserveCharge(ownerId: $ownerId, year: $date) {
      id
      yearEndSlot {
        id
        status
        generatedWithErrors
        failureReasons
      }
    }
  }
`;

const generateSecuritiesFairValueChargeMutation: MutationNode<UseGenerateFinancialChargeGenerateSecuritiesFairValueChargeMutation> = graphql`
  mutation UseGenerateFinancialChargeGenerateSecuritiesFairValueChargeMutation(
    $ownerId: UUID!
    $date: TimelessDate!
  ) {
    generateSecuritiesFairValueCharge(ownerId: $ownerId, year: $date) {
      id
      yearEndSlot {
        id
        status
        generatedWithErrors
        failureReasons
      }
    }
  }
`;

export enum FinancialChargeEnum {
  Revaluation = 'Revaluation',
  BankDeposits = 'BankDeposits',
  TaxExpenses = 'TaxExpenses',
  Depreciation = 'Depreciation',
  RecoveryReserve = 'RecoveryReserve',
  VacationReserve = 'VacationReserve',
  SecuritiesFairValue = 'SecuritiesFairValue',
}

type Variables<T extends FinancialChargeEnum> = {
  type: T;
} & (T extends FinancialChargeEnum.Revaluation
  ? UseGenerateFinancialChargeGenerateRevaluationChargeMutation['variables']
  : T extends FinancialChargeEnum.BankDeposits
    ? UseGenerateFinancialChargeGenerateBankDepositsRevaluationChargeMutation['variables']
    : T extends FinancialChargeEnum.TaxExpenses
      ? UseGenerateFinancialChargeGenerateTaxExpensesChargeMutation['variables']
      : T extends FinancialChargeEnum.Depreciation
        ? UseGenerateFinancialChargeGenerateDepreciationChargeMutation['variables']
        : T extends FinancialChargeEnum.RecoveryReserve
          ? UseGenerateFinancialChargeGenerateRecoveryReserveChargeMutation['variables']
          : T extends FinancialChargeEnum.VacationReserve
            ? UseGenerateFinancialChargeGenerateVacationReserveChargeMutation['variables']
            : T extends FinancialChargeEnum.SecuritiesFairValue
              ? UseGenerateFinancialChargeGenerateSecuritiesFairValueChargeMutation['variables']
              : never);

/** The new charge, with where its year-end slot stands: FAILED when its ledger was not generated */
type GeneratedCharge = {
  id: string;
  yearEndSlot?: {
    status: string;
    generatedWithErrors: boolean;
    failureReasons: readonly string[];
  } | null;
};

type UseGenerateFinancialCharge = {
  fetching: boolean;
  /**
   * Resolves `true` when the charge exists once the call is over, so the caller should refresh:
   * it was created (also when generating its ledger failed, which is said in a warning), or the
   * server refused it because the business already had it for the period.
   */
  generateFinancialCharge: (variables: Variables<FinancialChargeEnum>) => Promise<boolean>;
};

const NOTIFICATION_ID = 'generateFinancialCharge';

/** Each type's own mutation document, which keys its dedupe guard. */
const FINANCIAL_CHARGE_DOCUMENTS: Record<FinancialChargeEnum, object> = {
  [FinancialChargeEnum.Revaluation]: generateRevaluationChargeMutation,
  [FinancialChargeEnum.BankDeposits]: generateBankDepositsRevaluationChargeMutation,
  [FinancialChargeEnum.TaxExpenses]: generateTaxExpensesChargeMutation,
  [FinancialChargeEnum.Depreciation]: generateDepreciationChargeMutation,
  [FinancialChargeEnum.RecoveryReserve]: generateRecoveryReserveChargeMutation,
  [FinancialChargeEnum.VacationReserve]: generateVacationReserveChargeMutation,
  [FinancialChargeEnum.SecuritiesFairValue]: generateSecuritiesFairValueChargeMutation,
};

/**
 * The server's `extensions.code` when a charge needs securities tax categories the business has not
 * chosen (`SECURITIES_SETTINGS_MISSING_CODE` in the server's fair value ledger helper)
 */
const SECURITIES_SETTINGS_MISSING_CODE = 'SECURITIES_SETTINGS_MISSING';

/**
 * The explanation and owner of a "securities settings missing" rejection, or `null` for any other
 * result. The server throws it before creating anything, so the call can be retried at once.
 */
export function getSecuritiesSettingsMissing(res: {
  error?: ResponseError;
}): { message: string; ownerId: string } | null {
  const graphqlError = res.error?.graphQLErrors?.find(
    error => error.extensions?.code === SECURITIES_SETTINGS_MISSING_CODE,
  );
  const ownerId = graphqlError?.extensions?.ownerId;
  if (!graphqlError || typeof ownerId !== 'string') {
    return null;
  }
  return { message: graphqlError.message, ownerId };
}

/**
 * The server's `extensions.code` when the business already has the charge for the period
 * (`FINANCIAL_CHARGE_ALREADY_EXISTS_CODE` in the server's financial charge lookup helper)
 */
const FINANCIAL_CHARGE_ALREADY_EXISTS_CODE = 'FINANCIAL_CHARGE_ALREADY_EXISTS';

/**
 * The explanation and the existing charge of an "already exists" rejection, or `null` for any
 * other result. The server refuses before creating anything.
 */
export function getFinancialChargeAlreadyExists(res: {
  error?: ResponseError;
}): { message: string; chargeId: string } | null {
  const graphqlError = res.error?.graphQLErrors?.find(
    error => error.extensions?.code === FINANCIAL_CHARGE_ALREADY_EXISTS_CODE,
  );
  const chargeId = graphqlError?.extensions?.chargeId;
  if (!graphqlError || typeof chargeId !== 'string') {
    return null;
  }
  return { message: graphqlError.message, chargeId };
}

/**
 * The server's `extensions.code` when data the charge is computed from is missing
 * (`YEAR_END_INPUTS_MISSING_CODE` in the server's year-end inputs helper)
 */
const YEAR_END_INPUTS_MISSING_CODE = 'YEAR_END_INPUTS_MISSING';

/**
 * What is missing, by a "year-end inputs missing" rejection, a line each after the first; `null`
 * for any other result. The server refuses before creating anything.
 */
export function getYearEndInputsMissing(res: { error?: ResponseError }): string | null {
  return (
    res.error?.graphQLErrors?.find(error => error.extensions?.code === YEAR_END_INPUTS_MISSING_CODE)
      ?.message ?? null
  );
}

/** Stops a generation the server refused for its missing inputs; the message is for the user */
class InputsMissingError extends Error {}

export const useGenerateFinancialCharge = (): UseGenerateFinancialCharge => {
  // TODO: add authentication
  // TODO: add local data update method after chang e

  const [{ fetching: fetchingRevaluationCharge }, mutateRevaluationCharge] = useMutation(
    generateRevaluationChargeMutation,
  );
  const [{ fetching: fetchingBankDepositsRevaluationCharge }, mutateBankDepositsRevaluationCharge] =
    useMutation(generateBankDepositsRevaluationChargeMutation);
  const [{ fetching: fetchingTaxExpensesCharge }, mutateTaxExpensesCharge] = useMutation(
    generateTaxExpensesChargeMutation,
  );
  const [{ fetching: fetchingDepreciationCharge }, mutateDepreciationCharge] = useMutation(
    generateDepreciationChargeMutation,
  );
  const [{ fetching: fetchingRecoveryReserveCharge }, mutateRecoveryReserveCharge] = useMutation(
    generateRecoveryReserveChargeMutation,
  );
  const [{ fetching: fetchingVacationReserveCharge }, mutateVacationReserveCharge] = useMutation(
    generateVacationReserveChargeMutation,
  );
  const [{ fetching: fetchingSecuritiesFairValueCharge }, mutateSecuritiesFairValueCharge] =
    useMutation(generateSecuritiesFairValueChargeMutation);
  const fetching =
    fetchingSecuritiesFairValueCharge ||
    fetchingRevaluationCharge ||
    fetchingBankDepositsRevaluationCharge ||
    fetchingTaxExpensesCharge ||
    fetchingDepreciationCharge ||
    fetchingRecoveryReserveCharge ||
    fetchingVacationReserveCharge;

  const generateFinancialCharge = useCallback(
    async (variablesAndType: Variables<FinancialChargeEnum>) => {
      const { type, ...variables } = variablesAndType;
      const message = t('Error generating financial charge [{type}]', { type });
      const notificationId = `${NOTIFICATION_ID}-${type}`;

      // The server refuses a charge the business already has, but a repeat is still blocked for
      // the window, so a double click shows no error. These mutations have no `CommonError`
      // result: any other failure may have run, so the window is kept.
      const release = claimMutationCall(
        FINANCIAL_CHARGE_DOCUMENTS[type],
        variables,
        MUTATION_DEDUPE_WINDOW_MS,
      );
      if (!release) {
        notifyDuplicateBlocked(notificationId);
        return false;
      }

      toast.loading(t('Generating financial charge'), {
        id: notificationId,
      });

      let charge: GeneratedCharge | undefined;
      let keepDedupeWindow = true;

      /**
       * Explains a rejection of a charge the business already has, with a link to it. Nothing was
       * created, so the guard is released at once. A rejection for missing inputs is thrown: every
       * type can get it.
       */
      const alreadyExists = (res: { error?: ResponseError }): boolean => {
        const inputsMissing = getYearEndInputsMissing(res);
        if (inputsMissing) {
          // nothing was created: let the user retry once the data is entered
          keepDedupeWindow = false;
          throw new InputsMissingError(serverText(inputsMissing));
        }
        const existing = getFinancialChargeAlreadyExists(res);
        if (!existing) {
          return false;
        }
        toast.info(t('Charge already exists'), {
          id: notificationId,
          description: existing.message,
          action: {
            label: t('Open charge'),
            onClick: () =>
              window.open(ROUTES.CHARGES.DETAIL(existing.chargeId), '_blank', 'noopener'),
          },
          duration: 100_000,
          closeButton: true,
        });
        keepDedupeWindow = false;
        return true;
      };
      try {
        switch (type) {
          case FinancialChargeEnum.Revaluation: {
            const res = await mutateRevaluationCharge(variables);
            if (alreadyExists(res)) {
              return true;
            }
            charge = handleCommonErrors(res, message, notificationId)?.generateRevaluationCharge;
            break;
          }
          case FinancialChargeEnum.BankDeposits: {
            const res = await mutateBankDepositsRevaluationCharge(variables);
            if (alreadyExists(res)) {
              return true;
            }
            charge = handleCommonErrors(
              res,
              message,
              notificationId,
            )?.generateBankDepositsRevaluationCharge;
            break;
          }
          case FinancialChargeEnum.TaxExpenses: {
            const res = await mutateTaxExpensesCharge(variables);
            if (alreadyExists(res)) {
              return true;
            }
            charge = handleCommonErrors(res, message, notificationId)?.generateTaxExpensesCharge;
            break;
          }
          case FinancialChargeEnum.Depreciation: {
            const res = await mutateDepreciationCharge(variables);
            if (alreadyExists(res)) {
              return true;
            }
            charge = handleCommonErrors(res, message, notificationId)?.generateDepreciationCharge;
            break;
          }
          case FinancialChargeEnum.RecoveryReserve: {
            const res = await mutateRecoveryReserveCharge(variables);
            if (alreadyExists(res)) {
              return true;
            }
            charge = handleCommonErrors(
              res,
              message,
              notificationId,
            )?.generateRecoveryReserveCharge;
            break;
          }
          case FinancialChargeEnum.VacationReserve: {
            const res = await mutateVacationReserveCharge(variables);
            if (alreadyExists(res)) {
              return true;
            }
            charge = handleCommonErrors(
              res,
              message,
              notificationId,
            )?.generateVacationReserveCharge;
            break;
          }
          case FinancialChargeEnum.SecuritiesFairValue: {
            const res = await mutateSecuritiesFairValueCharge(variables);
            const settingsMissing = getSecuritiesSettingsMissing(res);
            if (settingsMissing) {
              toast.error(t('Securities settings needed'), {
                id: notificationId,
                description: settingsMissing.message,
                // a new tab, so the screen that asked stays as it was and the charge can be
                // generated again from it once the settings are saved
                action: {
                  label: t('Open settings'),
                  onClick: () =>
                    window.open(
                      ROUTES.BUSINESSES.DETAIL_TAB(settingsMissing.ownerId, 'admin'),
                      '_blank',
                      'noopener',
                    ),
                },
                duration: 100_000,
                closeButton: true,
              });
              // rejected before anything was created: let the user retry once the settings are saved
              keepDedupeWindow = false;
              return false;
            }
            if (alreadyExists(res)) {
              return true;
            }
            const data = handleCommonErrors(res, message, notificationId);
            charge = data?.generateSecuritiesFairValueCharge;
            break;
          }
          default:
            throw new Error(`Unknown financial charge type: ${type}`);
        }
        if (charge?.id && charge.yearEndSlot?.status === 'FAILED') {
          // the charge was created, but its ledger is missing or incomplete: say which, and why
          toast.warning(
            charge.yearEndSlot.generatedWithErrors
              ? t('Charge created, but its ledger was generated with errors')
              : t('Charge created, but its ledger was not generated'),
            {
              id: notificationId,
              description: ChargeLink({
                chargeId: charge.id,
                label:
                  charge.yearEndSlot.failureReasons.map(reason => serverText(reason)).join(' ') ||
                  t('Open the charge to see why'),
              }),
              duration: 100_000,
              closeButton: true,
            },
          );
          return true;
        }
        if (charge?.id && charge.yearEndSlot?.status === 'STALE') {
          // generated, but what is stored is not what was generated: the store did not go through
          toast.warning(t('Charge created, but its ledger was not stored'), {
            id: notificationId,
            description: ChargeLink({
              chargeId: charge.id,
              label: t('Open the charge and regenerate its ledger'),
            }),
            duration: 100_000,
            closeButton: true,
          });
          return true;
        }
        if (charge?.id) {
          toast.success(t('Success'), {
            id: notificationId,
            description: ChargeLink({
              chargeId: charge.id,
              label: t('New {type} charge created', { type }),
            }),
          });
          return true;
        }
      } catch (e) {
        if (e instanceof InputsMissingError) {
          toast.error(t('Data is missing'), {
            id: notificationId,
            description: e.message,
            className: 'whitespace-pre-line',
            duration: 100_000,
            closeButton: true,
          });
          return false;
        }
        console.error(`${message}: ${e}`);
        toast.error(t('Error'), {
          id: notificationId,
          description: message,
          duration: 100_000,
          closeButton: true,
        });
        return false;
      } finally {
        release(keepDedupeWindow);
      }
      return false;
    },
    [
      mutateBankDepositsRevaluationCharge,
      mutateDepreciationCharge,
      mutateRecoveryReserveCharge,
      mutateRevaluationCharge,
      mutateSecuritiesFairValueCharge,
      mutateTaxExpensesCharge,
      mutateVacationReserveCharge,
    ],
  );

  return {
    fetching,
    generateFinancialCharge,
  };
};
