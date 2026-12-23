/* oxlint-disable @typescript-eslint/no-unused-expressions -- used by codegen */
import { useCallback } from 'react';
import { toast } from 'sonner';
import { useMutation, type OperationResult } from 'urql';
import { ChargeLink } from '@/components/common/buttons/charge-link.js';
import { ROUTES } from '@/router/routes.js';
import {
  GenerateBankDepositsRevaluationChargeDocument,
  GenerateDepreciationChargeDocument,
  GenerateRecoveryReserveChargeDocument,
  GenerateRevaluationChargeDocument,
  GenerateSecuritiesFairValueChargeDocument,
  GenerateTaxExpensesChargeDocument,
  GenerateVacationReserveChargeDocument,
  type GenerateBankDepositsRevaluationChargeMutationVariables,
  type GenerateDepreciationChargeMutationVariables,
  type GenerateRecoveryReserveChargeMutationVariables,
  type GenerateRevaluationChargeMutationVariables,
  type GenerateSecuritiesFairValueChargeMutationVariables,
  type GenerateTaxExpensesChargeMutationVariables,
  type GenerateVacationReserveChargeMutationVariables,
} from '../gql/graphql.js';
import { handleCommonErrors } from '../helpers/error-handling.js';
import {
  claimMutationCall,
  MUTATION_DEDUPE_WINDOW_MS,
  notifyDuplicateBlocked,
} from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';

/* GraphQL */ `
  mutation GenerateRevaluationCharge($ownerId: UUID!, $date: TimelessDate!) {
    generateRevaluationCharge(ownerId: $ownerId, date: $date) {
      id
    }
  }
`;

/* GraphQL */ `
  mutation GenerateBankDepositsRevaluationCharge($ownerId: UUID!, $date: TimelessDate!) {
    generateBankDepositsRevaluationCharge(ownerId: $ownerId, date: $date) {
      id
    }
  }
`;

/* GraphQL */ `
  mutation GenerateTaxExpensesCharge($ownerId: UUID!, $date: TimelessDate!) {
    generateTaxExpensesCharge(ownerId: $ownerId, year: $date) {
      id
    }
  }
`;

/* GraphQL */ `
  mutation GenerateDepreciationCharge($ownerId: UUID!, $date: TimelessDate!) {
    generateDepreciationCharge(ownerId: $ownerId, year: $date) {
      id
    }
  }
`;

/* GraphQL */ `
  mutation GenerateRecoveryReserveCharge($ownerId: UUID!, $date: TimelessDate!) {
    generateRecoveryReserveCharge(ownerId: $ownerId, year: $date) {
      id
    }
  }
`;

/* GraphQL */ `
  mutation GenerateVacationReserveCharge($ownerId: UUID!, $date: TimelessDate!) {
    generateVacationReserveCharge(ownerId: $ownerId, year: $date) {
      id
    }
  }
`;

/* GraphQL */ `
  mutation GenerateSecuritiesFairValueCharge($ownerId: UUID!, $date: TimelessDate!) {
    generateSecuritiesFairValueCharge(ownerId: $ownerId, year: $date) {
      id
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
  ? GenerateRevaluationChargeMutationVariables
  : T extends FinancialChargeEnum.BankDeposits
    ? GenerateBankDepositsRevaluationChargeMutationVariables
    : T extends FinancialChargeEnum.TaxExpenses
      ? GenerateTaxExpensesChargeMutationVariables
      : T extends FinancialChargeEnum.Depreciation
        ? GenerateDepreciationChargeMutationVariables
        : T extends FinancialChargeEnum.RecoveryReserve
          ? GenerateRecoveryReserveChargeMutationVariables
          : T extends FinancialChargeEnum.VacationReserve
            ? GenerateVacationReserveChargeMutationVariables
            : T extends FinancialChargeEnum.SecuritiesFairValue
              ? GenerateSecuritiesFairValueChargeMutationVariables
              : never);

type UseGenerateFinancialCharge = {
  fetching: boolean;
  /**
   * Resolves `true` when the charge exists once the call is over, so the caller should refresh:
   * it was created, or the server refused it because the business already had it for the period.
   */
  generateFinancialCharge: (variables: Variables<FinancialChargeEnum>) => Promise<boolean>;
};

const NOTIFICATION_ID = 'generateFinancialCharge';

/** Each type's own mutation document, which keys its dedupe guard. */
const FINANCIAL_CHARGE_DOCUMENTS: Record<FinancialChargeEnum, object> = {
  [FinancialChargeEnum.Revaluation]: GenerateRevaluationChargeDocument,
  [FinancialChargeEnum.BankDeposits]: GenerateBankDepositsRevaluationChargeDocument,
  [FinancialChargeEnum.TaxExpenses]: GenerateTaxExpensesChargeDocument,
  [FinancialChargeEnum.Depreciation]: GenerateDepreciationChargeDocument,
  [FinancialChargeEnum.RecoveryReserve]: GenerateRecoveryReserveChargeDocument,
  [FinancialChargeEnum.VacationReserve]: GenerateVacationReserveChargeDocument,
  [FinancialChargeEnum.SecuritiesFairValue]: GenerateSecuritiesFairValueChargeDocument,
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
export function getSecuritiesSettingsMissing(
  res: Pick<OperationResult, 'error'>,
): { message: string; ownerId: string } | null {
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
export function getFinancialChargeAlreadyExists(
  res: Pick<OperationResult, 'error'>,
): { message: string; chargeId: string } | null {
  const graphqlError = res.error?.graphQLErrors?.find(
    error => error.extensions?.code === FINANCIAL_CHARGE_ALREADY_EXISTS_CODE,
  );
  const chargeId = graphqlError?.extensions?.chargeId;
  if (!graphqlError || typeof chargeId !== 'string') {
    return null;
  }
  return { message: graphqlError.message, chargeId };
}

export const useGenerateFinancialCharge = (): UseGenerateFinancialCharge => {
  // TODO: add authentication
  // TODO: add local data update method after chang e

  const [{ fetching: fetchingRevaluationCharge }, mutateRevaluationCharge] = useMutation(
    GenerateRevaluationChargeDocument,
  );
  const [{ fetching: fetchingBankDepositsRevaluationCharge }, mutateBankDepositsRevaluationCharge] =
    useMutation(GenerateBankDepositsRevaluationChargeDocument);
  const [{ fetching: fetchingTaxExpensesCharge }, mutateTaxExpensesCharge] = useMutation(
    GenerateTaxExpensesChargeDocument,
  );
  const [{ fetching: fetchingDepreciationCharge }, mutateDepreciationCharge] = useMutation(
    GenerateDepreciationChargeDocument,
  );
  const [{ fetching: fetchingRecoveryReserveCharge }, mutateRecoveryReserveCharge] = useMutation(
    GenerateRecoveryReserveChargeDocument,
  );
  const [{ fetching: fetchingVacationReserveCharge }, mutateVacationReserveCharge] = useMutation(
    GenerateVacationReserveChargeDocument,
  );
  const [{ fetching: fetchingSecuritiesFairValueCharge }, mutateSecuritiesFairValueCharge] =
    useMutation(GenerateSecuritiesFairValueChargeDocument);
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

      let charge: { id: string } | undefined;
      let keepDedupeWindow = true;

      /**
       * Explains a rejection of a charge the business already has, with a link to it. Nothing was
       * created, so the guard is released at once.
       */
      const alreadyExists = (res: Pick<OperationResult, 'error'>): boolean => {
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
