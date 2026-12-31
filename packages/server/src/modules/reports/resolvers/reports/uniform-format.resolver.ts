import { GraphQLError } from 'graphql';
import {
  generateUniformFormatReport,
  ShaamFormatError,
  type ReportInput,
  type ReportOutput,
} from '@accounter/shaam-uniform-format-generator';
import { getLogger } from '../../../../observability/log.js';
import { ENVIRONMENT } from '../../../../shared/tokens.js';
import {
  accountsForUniformFormat,
  businessForUniformFormat,
  journalEntriesForUniformFormat,
  reconcileUniformFormat,
  UNIFORM_FORMAT_FAILED,
  UNIFORM_FORMAT_MISSING_DETAILS,
  UNIFORM_FORMAT_NOT_BALANCED,
  uniformFormatRefusedError,
} from '../../helpers/uniform-format.helper.js';
import type { ReportsModule } from '../../types.js';

const { log } = getLogger(import.meta.url);

/**
 * What to throw when a step of the export fails. An error written for the user goes on as it is.
 * Any other one is a fault of the server: its text may hold details of the database, so it is
 * logged, and the user reads which step failed (a plain Error would be masked as `Unexpected
 * error.`, which does not even say that).
 */
function stepError(error: unknown, message: string): GraphQLError {
  if (error instanceof GraphQLError) {
    return error;
  }
  log('error', 'uniform-format-failed', { step: message, error });
  return new GraphQLError(message, { extensions: { code: UNIFORM_FORMAT_FAILED } });
}

/** The record an issue of the format validation is about: `accounts.3.name` is the account's id */
function subjectOfIssue(input: ReportInput, field: string): string {
  const [list, index] = field.split('.');
  if (list === 'accounts' || list === 'journalEntries') {
    return input[list][Number(index)]?.id ?? '';
  }
  return input.business.businessId;
}

function generateFiles(input: ReportInput): ReportOutput {
  try {
    return generateUniformFormatReport(input, { fileNameBase: '', validationMode: 'collect-all' });
  } catch (error) {
    if (error instanceof ShaamFormatError && error.errors.length > 0) {
      const problems: string[] = [];
      for (const { field, message } of error.errors) {
        problems.push(
          `The format does not accept the field ${field} of ${subjectOfIssue(input, field)}: ${message}`,
        );
      }
      throw uniformFormatRefusedError(UNIFORM_FORMAT_MISSING_DETAILS, problems);
    }
    throw stepError(
      error,
      'The uniform format files were not produced, because writing them failed. The cause is in the log of the server',
    );
  }
}

export const uniformFormat: NonNullable<ReportsModule.QueryResolvers['uniformFormat']> = async (
  _,
  { fromDate, toDate },
  context,
  info,
) => {
  const { injector } = context;
  const { software } = injector.get(ENVIRONMENT);
  const [ledgerAccounts, mainBusiness, journal] = await Promise.all([
    accountsForUniformFormat(context, info, fromDate, toDate).catch(error => {
      throw stepError(
        error,
        'The uniform format files were not produced, because reading the accounts failed. The cause is in the log of the server',
      );
    }),
    businessForUniformFormat(injector, fromDate, toDate).catch(error => {
      throw stepError(
        error,
        'The uniform format files were not produced, because reading the details of the business failed. The cause is in the log of the server',
      );
    }),
    journalEntriesForUniformFormat(injector, fromDate, toDate).catch(error => {
      throw stepError(
        error,
        'The uniform format files were not produced, because reading the ledger failed. The cause is in the log of the server',
      );
    }),
  ]);

  // a file whose journal lines and accounts disagree is not handed out
  const reconciled = await reconcileUniformFormat(injector, journal, ledgerAccounts.accounts).catch(
    error => {
      throw stepError(
        error,
        'The uniform format files were not produced, because comparing the accounts with the ledger failed. The cause is in the log of the server',
      );
    },
  );

  // everything there is to fix, in one refusal
  const missingDetails = [...mainBusiness.problems, ...ledgerAccounts.problems];
  if (missingDetails.length > 0 || reconciled.problems.length > 0) {
    throw uniformFormatRefusedError(
      missingDetails.length > 0 ? UNIFORM_FORMAT_MISSING_DETAILS : UNIFORM_FORMAT_NOT_BALANCED,
      [...missingDetails, ...reconciled.problems],
    );
  }

  const report = generateFiles({
    journalEntries: journal.journalEntries,
    accounts: reconciled.accounts,
    business: mainBusiness.business,
    documents: [],
    inventory: [],
    software,
  });

  const warnings = [...reconciled.warnings, ...ledgerAccounts.warnings];
  if (journal.journalEntries.length === 0) {
    const noRecordsMessage =
      'The business has no ledger records in the period, so the files have no journal entries. They hold only the accounts that have an opening balance, if there are any';
    warnings.unshift(noRecordsMessage);
  }
  // about the files as a whole, so it comes before what is said of their lines
  if (!software.registrationNumber) {
    const notRegisteredMessage =
      'The software is not registered with the Israeli Tax Authority as bookkeeping software, so these files are not official files to hand in. Its registration number is written in them as zeros';
    warnings.unshift(notRegisteredMessage);
  }

  return { ini: report.iniText, bkmvdata: report.dataText, warnings };
};
