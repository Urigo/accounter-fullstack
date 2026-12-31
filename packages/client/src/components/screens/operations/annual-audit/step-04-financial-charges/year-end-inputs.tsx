import { useCallback, useMemo, type ReactElement } from 'react';
import { AlertCircle, CheckCircle2, Clock } from 'lucide-react';
import { useQuery } from 'urql';
import { serverText } from '@/i18n/server-text.js';
import { ROUTES } from '@/router/routes.js';
import {
  AnnualFinancialChargeInputsDocument,
  type AnnualFinancialChargeInputsQuery,
  type YearEndFinancialChargeKind,
} from '../../../../../gql/graphql.js';
import type { TimelessDateString } from '../../../../../helpers/dates.js';
import { t } from '../../../../../i18n/index.js';
import { SUPPRESS_ERROR_TOAST_CONTEXT } from '../../../../../providers/urql-error-handler.js';
import { Button } from '../../../../ui/button.js';

// What each charge is computed from, and what of it is missing. A query of its own, over every slot:
// the server refuses to generate a charge with a required input missing, so the step says so first
// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query AnnualFinancialChargeInputs($ownerId: UUID, $year: TimelessDate!) {
    annualFinancialCharges(ownerId: $ownerId, year: $year) {
      id
      slots {
        id
        kind
        locked
        estimate
        inputs {
          id
          kind
          required
          subject
          subjectId
          state
          issue
        }
      }
    }
  }
`;

type InputsSlot = AnnualFinancialChargeInputsQuery['annualFinancialCharges']['slots'][number];
export type YearEndInput = InputsSlot['inputs'][number];

const isEstimated = (input: YearEndInput) => input.state === 'ESTIMATED';
const isMissing = (input: YearEndInput) => input.state === 'MISSING';
const isBlocking = (input: YearEndInput) => input.required && isMissing(input);

/**
 * The inputs of the year's charges, by kind, whether a required one is missing, and whether a charge
 * generated now is an estimate, because the period has not ended
 */
export function useYearEndInputs(ownerId: string | undefined, year: TimelessDateString) {
  const [{ data, fetching, error }, refetchQuery] = useQuery({
    query: AnnualFinancialChargeInputsDocument,
    variables: { ownerId, year },
    pause: !ownerId,
    context: SUPPRESS_ERROR_TOAST_CONTEXT,
  });
  const refetch = useCallback(
    () => refetchQuery({ requestPolicy: 'network-only' }),
    [refetchQuery],
  );
  const slots = data?.annualFinancialCharges.slots;
  const byKind = useMemo(
    () =>
      new Map<
        YearEndFinancialChargeKind,
        { inputs: readonly YearEndInput[]; blocked: boolean; estimate: boolean }
      >(
        slots?.map(({ kind, inputs, locked, estimate }) => [
          kind,
          // a locked year is as it was reported: nothing is generated in it any more
          { inputs, blocked: !locked && inputs.some(isBlocking), estimate },
        ]),
      ),
    [slots],
  );
  return { byKind, checking: !!ownerId && fetching && !data, error, refetch };
}

/** The screen an input is entered on, or `null` when no screen enters it */
export function yearEndInputLink(
  { kind, subjectId }: Pick<YearEndInput, 'kind' | 'subjectId'>,
  year: number,
): { href: string; label: string } | null {
  switch (kind) {
    case 'SECURITY_PRICE':
      return {
        href: ROUTES.SECURITIES_YEAR_END_PRICES(year),
        label: t('Open the year-end prices'),
      };
    case 'SECURITY_COST':
      return subjectId
        ? { href: ROUTES.BUSINESSES.DETAIL(subjectId), label: t('Open the security') }
        : null;
    case 'VACATION_BALANCE':
      return subjectId
        ? { href: ROUTES.WORKERS.DETAIL(subjectId, 'leave'), label: t('Open the leave balances') }
        : null;
    case 'DECEMBER_WAGE':
    case 'DECEMBER_SALARY':
      return { href: ROUTES.SALARIES, label: t('Open the salaries') };
    case 'ASSET_REGISTER':
      return { href: ROUTES.REPORTS.DEPRECIATION(), label: t('Open the depreciation report') };
    // the rates are loaded daily, and the other charges are on this same step
    case 'EXCHANGE_RATE':
    case 'RECOVERY_DAY_VALUE':
    case 'CORPORATE_TAX_RATE':
    case 'YEAR_END_CHARGE':
      return null;
  }
}

/** Why a missing input has no link: whom to ask instead */
function noScreenHint(kind: YearEndInput['kind']): string | null {
  switch (kind) {
    case 'EXCHANGE_RATE':
      return t('Exchange rates are loaded automatically. If this one stays missing, ask support.');
    case 'RECOVERY_DAY_VALUE':
    case 'CORPORATE_TAX_RATE':
      return t('No screen enters it yet: ask support to add it.');
    default:
      return null;
  }
}

function inputKindLabel(kind: YearEndInput['kind']): string {
  switch (kind) {
    case 'SECURITY_PRICE':
      return t('Year-end price');
    case 'SECURITY_COST':
      return t('Units and cost');
    case 'EXCHANGE_RATE':
      return t('Exchange rate');
    case 'VACATION_BALANCE':
      return t('December vacation balance');
    case 'DECEMBER_WAGE':
      return t('December wage');
    case 'DECEMBER_SALARY':
      return t('December salary record');
    case 'RECOVERY_DAY_VALUE':
      return t('Recovery day value');
    case 'ASSET_REGISTER':
      return t('Asset register');
    case 'CORPORATE_TAX_RATE':
      return t('Corporate tax rate');
    case 'YEAR_END_CHARGE':
      return t('Year-end charge');
  }
}

/** How many missing inputs show before the charge is opened */
const MISSING_SHOWN = 5;

/** What of a charge's inputs is missing, required ones first, each with where it is entered */
export function MissingYearEndInputs({
  inputs,
  year,
  exists,
  onCheckAgain,
}: {
  inputs: readonly YearEndInput[];
  year: number;
  /** The charge exists: it can be regenerated without what is missing, only not created */
  exists: boolean;
  onCheckAgain: () => void;
}): ReactElement | null {
  const blocking = inputs.filter(isBlocking);
  const missing = [...blocking, ...inputs.filter(input => isMissing(input) && !input.required)];
  if (missing.length === 0) {
    return null;
  }
  return (
    <div className="pt-2 ps-6 text-xs">
      <div className="flex items-center gap-2">
        {blocking.length > 0 ? (
          <p className="text-orange-700">
            {exists
              ? t('The charge exists, but data it is computed from is missing:')
              : t('The charge cannot be generated until what is missing is entered:')}
          </p>
        ) : (
          <p className="text-muted-foreground">{t('Worth checking before generating:')}</p>
        )}
        {blocking.length > 0 && (
          <Button variant="outline" size="sm" onClick={onCheckAgain}>
            {t('Check again')}
          </Button>
        )}
      </div>
      <ul className="list-disc ps-4">
        {missing.slice(0, MISSING_SHOWN).map(input => (
          <li key={input.id} className={input.required ? 'text-orange-700' : undefined}>
            <InputText input={input} year={year} />
          </li>
        ))}
      </ul>
      {missing.length > MISSING_SHOWN && (
        <p className="ps-4 text-muted-foreground">
          {t('And {count} more: open the charge to see them all.', {
            count: missing.length - MISSING_SHOWN,
          })}
        </p>
      )}
    </div>
  );
}

/** The inputs that are not known before the period ends, each with the value used in its place */
export function EstimatedYearEndInputs({
  inputs,
  year,
}: {
  inputs: readonly YearEndInput[];
  year: number;
}): ReactElement | null {
  const estimated = inputs.filter(isEstimated);
  if (estimated.length === 0) {
    return null;
  }
  return (
    <div className="pt-2 ps-6 text-xs text-amber-800">
      <p>{t('Estimated from the latest known values:')}</p>
      <ul className="list-disc ps-4">
        {estimated.slice(0, MISSING_SHOWN).map(input => (
          <li key={input.id}>
            <InputText input={input} year={year} />
          </li>
        ))}
      </ul>
      {estimated.length > MISSING_SHOWN && (
        <p className="ps-4">
          {t('And {count} more: open the charge to see them all.', {
            count: estimated.length - MISSING_SHOWN,
          })}
        </p>
      )}
    </div>
  );
}

/** Everything the charge is computed from: present, missing or estimated */
export function YearEndInputsList({
  inputs,
  year,
}: {
  inputs: readonly YearEndInput[];
  year: number;
}): ReactElement | null {
  if (inputs.length === 0) {
    return null;
  }
  return (
    <div className="text-xs">
      <p className="font-medium">{t('What this charge needs')}</p>
      <ul className="space-y-1 pt-1">
        {inputs.map(input => (
          <li key={input.id} className="flex items-start gap-1.5">
            {isMissing(input) ? (
              <AlertCircle
                className={`mt-0.5 h-3 w-3 shrink-0 ${input.required ? 'text-orange-600' : 'text-gray-400'}`}
                aria-label={input.required ? t('Missing') : t('To check')}
              />
            ) : isEstimated(input) ? (
              <Clock
                className="mt-0.5 h-3 w-3 shrink-0 text-amber-600"
                aria-label={t('Estimated')}
              />
            ) : (
              <CheckCircle2
                className="mt-0.5 h-3 w-3 shrink-0 text-green-600"
                aria-label={t('Present')}
              />
            )}
            <span>
              <InputText input={input} year={year} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function InputText({ input, year }: { input: YearEndInput; year: number }): ReactElement {
  const link = isMissing(input) ? yearEndInputLink(input, year) : null;
  const hint = isMissing(input) ? noScreenHint(input.kind) : null;
  const issue = input.issue && serverText(input.issue);
  // another charge's name is a sentence of the server; the other subjects are names and codes
  const subject =
    input.subject && input.kind === 'YEAR_END_CHARGE' ? serverText(input.subject) : input.subject;
  return (
    <>
      <span className="font-medium">
        {inputKindLabel(input.kind)}
        {subject && (
          <>
            {', '}
            <bdi>{subject}</bdi>
          </>
        )}
      </span>
      {issue && (
        <>
          : {issue}
          {(hint || link) && !issue.endsWith('.') && '.'}
        </>
      )}
      {hint && <> {hint}</>}
      {link && (
        <>
          {' '}
          <a href={link.href} className="underline">
            {link.label}
          </a>
        </>
      )}
    </>
  );
}
