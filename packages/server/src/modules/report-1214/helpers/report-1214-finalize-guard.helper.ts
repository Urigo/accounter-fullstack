import { GraphQLError } from 'graphql';
import { supportedTaxYears } from '@accounter/opcn1214-generator';
import type { Form1322 } from '../../report-1322/helpers/form-1322.helper.js';
import { describeForm } from '../../report-1322/helpers/report-1322-words.helper.js';
import type { Form1323 } from '../../report-1323/helpers/form-1323.helper.js';
import {
  foreignFormProblems,
  REPORT_1214_FOREIGN_APPENDIX_RULES,
} from './report-1214-foreign-appendix.helper.js';
import {
  formProblem,
  REPORT_1214_SECURITIES_FORMS_RULES,
} from './report-1214-securities-forms.helper.js';

/*
 * A final copy of forms 1322 or 1323 can no longer be changed, and the file of form 1214 is made
 * from it. So a form that the file cannot take is not finalized, whatever the reason given: it
 * would be missing from the file for good.
 *
 * A form that only the file has no room for, with more withholding accounts or countries than the
 * file takes, can be right as it is. It can be finalized, and is filed in another way.
 */

/** Whether Accounter makes the file of this year, or will once the year's layout is known */
const hasFile = (year: number) => year >= Math.min(...supportedTaxYears());

const describeForms1322Refusal = (key: string, year: number, problem: string, fix: string) =>
  `${describeForm(key)} of ${year} can't be finalized, as the file of form 1214 cannot take it: ${problem}. ${fix}`;
const describeForm1323Refusal = (year: number, problem: string, fix: string) =>
  `The form 1323 of ${year} can't be finalized, as the file of form 1214 cannot take it: ${problem}. ${fix}`;

function refuse(messages: string[]): void {
  if (messages.length > 0) {
    throw new GraphQLError(messages.join('\n'), { extensions: { code: 'BAD_USER_INPUT' } });
  }
}

/** Refuses to finalize forms 1322 when the file of form 1214 cannot take one of them */
export function assertFileTakesForms1322(year: number, forms: readonly Form1322[]): void {
  if (hasFile(year)) {
    refuse(
      forms.flatMap(form => {
        const found = formProblem(form);
        return found && found.ruleId !== REPORT_1214_SECURITIES_FORMS_RULES.securitiesFormOnPaper
          ? [describeForms1322Refusal(form.key, year, found.problem, found.fix)]
          : [];
      }),
    );
  }
}

/** Refuses to finalize form 1323 when the file of form 1214 cannot take it */
export function assertFileTakesForm1323(year: number, form: Form1323): void {
  if (hasFile(year)) {
    refuse(
      foreignFormProblems(form)
        .filter(
          ({ ruleId }) => ruleId !== REPORT_1214_FOREIGN_APPENDIX_RULES.foreignFormTooManyCountries,
        )
        .map(({ problem, fix }) => describeForm1323Refusal(year, problem, fix)),
    );
  }
}
