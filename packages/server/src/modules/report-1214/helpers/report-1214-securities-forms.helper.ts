import type { Injector } from 'graphql-modules';
import {
  supportedTaxYears,
  type CapitalGainsAppendix,
  type Withholder,
} from '@accounter/opcn1214-generator';
import { getLogger, serializeError } from '../../../observability/log.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { parseStoredReport1322 } from '../../report-1322/helpers/final-model.helper.js';
import type { Form1322, SecuritiesAccount } from '../../report-1322/helpers/form-1322.helper.js';
import { loadReport1322Data } from '../../report-1322/helpers/report-1322-data.helper.js';
import { describeForm } from '../../report-1322/helpers/report-1322-words.helper.js';
import {
  buildReport1322,
  DEFAULT_REPORT_1322_SETTINGS,
  type Report1322Model,
} from '../../report-1322/helpers/report-1322.helper.js';
import { Report1322Provider } from '../../report-1322/providers/report-1322.provider.js';
import type {
  Report1214AmountProto,
  Report1214IssueProto,
  Report1214ProfileProto,
} from '../types.js';
import { SECURITIES_TURNOVER_CODE } from './report-1214-securities-turnover.helper.js';

/*
 * The year's forms 1322 as capital-gains appendices of the form 1214 file: record 3060 when tax was
 * withheld, 3065 when it was not, 3064 for a real estate investment fund. The lines of form 1325
 * have no record in the file. Code 028, the number of forms, and declaration 833 are derived by the
 * generator from the appendices.
 *
 * TODO(form 1214, securities forms): the amounts are those of forms 1322, whose assumptions (the
 * commissions, which sales had tax withheld, what an asset abroad is) wait for the accountant.
 */

const { log } = getLogger(import.meta.url);

export const REPORT_1214_SECURITIES_FORMS_RULES = {
  /** warning: forms 1322 could not be read, so the file is without any of them. */
  securitiesFormsFailed: 'accounter.capitalGains.securitiesFormsFailed',
  /** warning: a form 1322 is not in the file, as something on it has to be mended first. */
  securitiesFormLeftOut: 'accounter.capitalGains.securitiesFormLeftOut',
  /**
   * warning: a form 1322 is not in the file, which has no room for all its withholding accounts. The
   * form can be right as it is, with nothing to mend: it is filed on paper.
   */
  securitiesFormOnPaper: 'accounter.capitalGains.securitiesFormOnPaper',
  /** warning: the forms in the file are the ones computed now, and not a final copy. */
  securitiesFormsNotFinal: 'accounter.capitalGains.securitiesFormsNotFinal',
  /** warning: the forms are in the file although checks of them fail. */
  securitiesFormsUnchecked: 'accounter.capitalGains.securitiesFormsUnchecked',
  /** warning: the profile counts forms that were not transmitted, which can be these forms. */
  securitiesFormsCountedTwice: 'accounter.capitalGains.securitiesFormsCountedTwice',
  /** warning: the sales the forms state are not the turnover of code 029. */
  securitiesFormsTurnoverDiffers: 'accounter.capitalGains.securitiesFormsTurnoverDiffers',
} as const;

/** The forms 1322 of a year that form 1214 attaches */
export type Report1214SecuritiesFormsSource = {
  /** Whether they are the year's final copy, or the forms as computed now */
  isFinal: boolean;
  forms: readonly Form1322[];
  /** The fields 56 of the forms together */
  salesTotal: number;
  /** How many checks of the forms fail */
  failedChecks: number;
};

/** The forms, or `null` with the reason (if there is one) as an issue. */
export interface Report1214SecuritiesForms {
  source: Report1214SecuritiesFormsSource | null;
  issues: Report1214IssueProto[];
}

const formsIssue = (
  ruleId: string,
  message: string,
  location: Pick<Report1214IssueProto, 'path' | 'code'> = { path: 'capitalGains' },
): Report1214IssueProto => ({ ruleId, severity: 'warning', message, ...location });

const sourceOf = (
  { forms, salesTotal, checks }: Report1322Model,
  isFinal: boolean,
): Report1214SecuritiesFormsSource => ({
  isFinal,
  forms,
  salesTotal,
  failedChecks: checks.filter(check => check.status === 'FAIL').length,
});

/**
 * Loads the year's forms 1322: the final copy of a year that was finalized, else the forms as
 * computed now, with what a person typed on them. Nothing is read for a year without a generator
 * layout or a business without an admin context. A failure is a warning: the report goes on
 * without the forms.
 */
export async function loadReport1214SecuritiesForms(
  injector: Injector,
  ownerId: string,
  year: number,
): Promise<Report1214SecuritiesForms> {
  if (!supportedTaxYears().includes(year)) {
    return { source: null, issues: [] };
  }
  try {
    const adminContext = await injector
      .get(AdminContextProvider)
      .adminContextByOwnerIdLoader.load(ownerId);
    if (!adminContext) {
      return { source: null, issues: [] };
    }
    const provider = injector.get(Report1322Provider);
    const final = await provider.getFinal(ownerId, year);
    if (final) {
      const stored = parseStoredReport1322(final.final_model);
      if (!stored) {
        throw new Error(
          `The finalized forms 1322 of ${year} are stored in a form this version cannot read`,
        );
      }
      return { source: sourceOf(stored, true), issues: [] };
    }
    const [settings, data] = await Promise.all([
      provider.getSettings(ownerId, year),
      loadReport1322Data(injector, { ownerId, year }),
    ]);
    const model = buildReport1322({ ...data, settings: settings ?? DEFAULT_REPORT_1322_SETTINGS });
    return { source: sourceOf(model, false), issues: [] };
  } catch (error) {
    log('error', 'report-1214-securities-forms-failed', { year, error: serializeError(error) });
    return {
      source: null,
      issues: [
        formsIssue(
          REPORT_1214_SECURITIES_FORMS_RULES.securitiesFormsFailed,
          `Forms 1322 of ${year} could not be read, so the file of form 1214 is without them. If the company sold traded securities in ${year}, do not file it: open forms 1322 and 1325 to see what is wrong`,
        ),
      ],
    };
  }
}

/** The accounts a form 1322 has room for in its record */
const MAX_WITHHOLDERS = 4;
/** The digits the record has for an amount, a branch and an account */
const MAX_AMOUNT = 9_999_999_999;
const MAX_BRANCH = 999;
const MAX_ACCOUNT = 999_999_999;

/** What keeps a form 1322 out of the file, and what to do about it; null when nothing does */
export function formProblem(
  form: Form1322,
): { ruleId: string; problem: string; fix: string } | null {
  const { securitiesFormLeftOut, securitiesFormOnPaper } = REPORT_1214_SECURITIES_FORMS_RULES;
  const { withholdingAccounts: accounts } = form;
  if (accounts.some(({ branch, account }) => branch > MAX_BRANCH || account > MAX_ACCOUNT)) {
    return {
      ruleId: securitiesFormLeftOut,
      problem: describeLongAccount(),
      fix: describeAccountFix(),
    };
  }
  const amounts = [...Object.values(amountsOf(form)), form.lossesCarriedForward];
  if (amounts.some(amount => !Number.isInteger(amount) || amount < 0 || amount > MAX_AMOUNT)) {
    return {
      ruleId: securitiesFormLeftOut,
      problem: describeUnwritableAmount(),
      fix: describeAmountFix(),
    };
  }
  // last: a form with something to mend is not right as it is, on paper either
  if (accounts.length > MAX_WITHHOLDERS) {
    return {
      ruleId: securitiesFormOnPaper,
      problem: describeTooManyAccounts(accounts.length),
      fix: describePaperFix(),
    };
  }
  return null;
}

const describeTooManyAccounts = (count: number) =>
  `tax was withheld in ${count} accounts and the file has room for ${MAX_WITHHOLDERS}`;
const describeLongAccount = () =>
  'the number of a branch or an account is longer than the file allows';
const describeUnwritableAmount = () =>
  'an amount on it is negative, is not in whole shekels, or is longer than the file allows';
const describePaperFix = () =>
  'Attach this form on paper, and count it in the 1214 profile as not transmitted';
const describeAccountFix = () => 'Check the bank accounts';
const describeAmountFix = () => 'Check its fields in forms 1322 and 1325';

/** The company column of the form (the corporate tax rate), and its sales. 0 is not written */
function amountsOf(form: Form1322) {
  const amounts = {
    '013': form.gain,
    '033': form.currentLossOffset,
    '063': form.carriedLossOffset,
    '085': form.otherCapitalLossOffset,
    '087': form.businessLossOffset,
    '056': form.salesTotal,
  };
  return Object.fromEntries(
    Object.entries(amounts).filter(([, amount]) => amount !== 0),
  ) as Partial<typeof amounts>;
}

const HAPOALIM = 12;

/** The bank by name, as form 1322 prints it: the file takes a name that starts in Hebrew */
const withholderOf = ({ bank, branch, account }: SecuritiesAccount): Withholder => ({
  name: bank === HAPOALIM ? 'בנק הפועלים' : `בנק ${bank}`,
  branch: String(branch),
  account: String(account),
});

function appendixOf(form: Form1322): CapitalGainsAppendix {
  const header = {
    foreignAsset: form.foreignAsset,
    soldToRelatedParty: form.soldToRelatedParty,
    boughtFromRelatedParty: form.boughtFromRelatedParty,
    gainFromInvestmentFund: form.reit,
    ...(form.withholdingAccounts.length > 0 && {
      withholders: form.withholdingAccounts.map(withholderOf),
    }),
    ...(form.lossesCarriedForward > 0 && { lossesCarriedForward: form.lossesCarriedForward }),
    amounts: amountsOf(form),
  };
  if (form.transactionSymbol !== 65) {
    return { symbol: form.transactionSymbol, ...header };
  }
  return {
    symbol: 65,
    withholdingStatus: form.period === 'H1' ? 'notWithheldFirstHalf' : 'notWithheldSecondHalf',
    ...header,
  };
}

/**
 * The appendices of the file, one per form 1322, and what a reader of the report should know about
 * them. Pure. A form the file cannot take is left out with a warning, so that the rest of the
 * report can still be made. A count typed in the profile is never changed.
 */
export function securitiesFormAppendices(
  year: number,
  source: Report1214SecuritiesFormsSource | null,
  profile: Pick<Report1214ProfileProto, 'capitalGainsSummary'>,
  rows: ReadonlyArray<Pick<Report1214AmountProto, 'code' | 'amount'>>,
): { appendices: CapitalGainsAppendix[]; issues: Report1214IssueProto[] } {
  // a final copy without forms may have been made before the year's sales were read: its sales, none,
  // are still compared with code 029
  if (!source || (!source.isFinal && source.forms.length === 0)) {
    return { appendices: [], issues: [] };
  }
  const appendices: CapitalGainsAppendix[] = [];
  const issues: Report1214IssueProto[] = [];
  for (const form of source.forms) {
    const found = formProblem(form);
    if (found) {
      // a final copy can no longer be changed
      const fix = source.isFinal ? describePaperFix() : found.fix;
      issues.push(
        formsIssue(
          found.ruleId,
          `${describeForm(form.key)} is missing from the file of form 1214: ${found.problem}. ${fix}`,
        ),
      );
    } else {
      appendices.push(appendixOf(form));
    }
  }
  if (!source.isFinal) {
    issues.push(
      formsIssue(
        REPORT_1214_SECURITIES_FORMS_RULES.securitiesFormsNotFinal,
        `The file of form 1214 takes forms 1322 of ${year} as they are computed now: they are not final, and can still change. Finalize them before filing`,
      ),
    );
  }
  if (source.failedChecks > 0) {
    issues.push(
      formsIssue(
        REPORT_1214_SECURITIES_FORMS_RULES.securitiesFormsUnchecked,
        `Some checks of forms 1322 of ${year}, which are part of the file of form 1214, fail (${source.failedChecks}). Look at the Checks tab of forms 1322 and 1325`,
      ),
    );
  }
  // the forms left out are counted there on purpose
  const leftOut = source.forms.length - appendices.length;
  const untransmitted = profile.capitalGainsSummary.untransmittedCount ?? 0;
  if (appendices.length > 0 && untransmitted > 0 && untransmitted !== leftOut) {
    issues.push(
      formsIssue(
        REPORT_1214_SECURITIES_FORMS_RULES.securitiesFormsCountedTwice,
        `The 1214 profile counts ${untransmitted} capital gains forms that are not transmitted, and the file now has the forms 1322 of ${year} (${appendices.length}). If the count was typed for these forms, they are counted twice in code 028: lower it in the 1214 profile`,
        { path: 'capitalGainsSummary.untransmittedCount', code: '028' },
      ),
    );
  }
  const turnover = rows.find(({ code }) => code === SECURITIES_TURNOVER_CODE)?.amount ?? 0;
  if (turnover !== source.salesTotal) {
    issues.push(
      formsIssue(
        REPORT_1214_SECURITIES_FORMS_RULES.securitiesFormsTurnoverDiffers,
        `The sales on forms 1322 of ${year} add up to ${source.salesTotal}, while code 029 states ${turnover}. Make them equal before filing`,
        { path: `amounts["${SECURITIES_TURNOVER_CODE}"]`, code: SECURITIES_TURNOVER_CODE },
      ),
    );
  }
  return { appendices, issues };
}
