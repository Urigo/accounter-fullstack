import { useId, useMemo, useState, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { t } from '../../../../i18n/index.js';
import type { StartSettingsLaterYearsQuery } from '../../../../relay/__generated__/StartSettingsLaterYearsQuery.graphql.js';
import { useSectionQuery } from '../../../../relay/section-query.js';
import { Alert, AlertDescription } from '../../../ui/alert.js';
import { Button } from '../../../ui/button.js';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '../../../ui/empty.js';

/**
 * Whether each of the years after the one shown has settings, in one request: a year with a saved
 * row has `updatedAt`. Six years are asked about at most, the ones nearest the year shown.
 */
const laterYearsQuery = graphql`
  query StartSettingsLaterYearsQuery(
    $y1: Int!
    $y2: Int!
    $y3: Int!
    $y4: Int!
    $y5: Int!
    $y6: Int!
    $w2: Boolean!
    $w3: Boolean!
    $w4: Boolean!
    $w5: Boolean!
    $w6: Boolean!
  ) {
    y1: financialStatementsSettings(year: $y1) {
      id
      year
      updatedAt
    }
    y2: financialStatementsSettings(year: $y2) @include(if: $w2) {
      id
      year
      updatedAt
    }
    y3: financialStatementsSettings(year: $y3) @include(if: $w3) {
      id
      year
      updatedAt
    }
    y4: financialStatementsSettings(year: $y4) @include(if: $w4) {
      id
      year
      updatedAt
    }
    y5: financialStatementsSettings(year: $y5) @include(if: $w5) {
      id
      year
      updatedAt
    }
    y6: financialStatementsSettings(year: $y6) @include(if: $w6) {
      id
      year
      updatedAt
    }
  }
`;

const SLOTS = 6;

/** The years after `year` that may have settings: up to the current year, the nearest first. */
export function laterYearCandidates(year: number, currentYear: number): number[] {
  const years: number[] = [];
  for (let next = year + 1; next <= currentYear && years.length < SLOTS; next += 1) {
    years.push(next);
  }
  return years;
}

/** The query's variables for the candidates: a slot with no year is switched off. */
export function laterYearsVariables(
  year: number,
  candidates: readonly number[],
): StartSettingsLaterYearsQuery['variables'] {
  const at = (slot: number) => candidates[slot] ?? year;
  return {
    y1: at(0),
    y2: at(1),
    y3: at(2),
    y4: at(3),
    y5: at(4),
    y6: at(5),
    w2: candidates.length > 1,
    w3: candidates.length > 2,
    w4: candidates.length > 3,
    w5: candidates.length > 4,
    w6: candidates.length > 5,
  };
}

const STANDARD = 'standard';
const EARLIER = 'earlier';
const laterValue = (year: number) => `later:${year}`;

type Props = {
  year: number;
  /** The latest earlier year that has settings; null when none has */
  inheritFromYear: number | null;
  /** A start is under way */
  starting: boolean;
  /** Starts the year: from the settings of `fromYear`, or from the standard layout without one */
  onStart: (fromYear: number | undefined) => void;
  /** The last year that may have settings */
  currentYear?: number;
};

/**
 * A year with no settings yet, and where they start from: the latest earlier year that has
 * settings, a later year that has them (a year started after the ones that follow it), or the
 * standard layout. The server copies from the latest earlier year whenever there is one and no
 * year is named, so the standard layout is offered only when no earlier year has settings.
 */
export function StartSettings({
  year,
  inheritFromYear,
  starting,
  onStart,
  currentYear = new Date().getFullYear(),
}: Props): ReactElement {
  const name = useId();
  const candidates = useMemo(() => laterYearCandidates(year, currentYear), [year, currentYear]);
  const [{ data, fetching, error }] = useSectionQuery<StartSettingsLaterYearsQuery>(
    laterYearsQuery,
    laterYearsVariables(year, candidates),
    { quiet: true, pause: candidates.length === 0 },
  );
  const laterYears = useMemo(() => {
    if (candidates.length === 0 || !data) {
      return [];
    }
    return [data.y1, data.y2, data.y3, data.y4, data.y5, data.y6]
      .filter(entry => entry != null && entry.updatedAt != null && candidates.includes(entry.year))
      .map(entry => entry!.year)
      .sort((a, b) => a - b);
  }, [data, candidates]);
  // Until the later years are known, the choice could still change under the person's hand
  const looking = candidates.length > 0 && !data && fetching;

  const options = useMemo(() => {
    const list: { value: string; fromYear: number | undefined; label: string }[] = [];
    if (inheritFromYear != null) {
      list.push({
        value: EARLIER,
        fromYear: inheritFromYear,
        label: t('Copy from {fromYear}, the latest earlier year that has settings', {
          fromYear: inheritFromYear,
        }),
      });
    }
    for (const later of laterYears) {
      list.push({
        value: laterValue(later),
        fromYear: later,
        label: t('Copy from {fromYear}, a later year that has settings', { fromYear: later }),
      });
    }
    if (inheritFromYear == null) {
      list.push({
        value: STANDARD,
        fromYear: undefined,
        label: t('The standard layout of a small Israeli company'),
      });
    }
    return list;
  }, [inheritFromYear, laterYears]);

  // A copy of the business's own layout before the standard one; the person's choice wins
  const [picked, setPicked] = useState<string | null>(null);
  const chosen = options.find(option => option.value === picked) ?? options[0]!;

  return (
    <Empty className="border" data-testid="no-settings">
      <EmptyHeader>
        <EmptyTitle>{t('The statements of {year} have no settings yet', { year })}</EmptyTitle>
        <EmptyDescription>
          {chosen.fromYear === undefined
            ? t(
                'They will start from the standard layout of a small Israeli company. Rows are then linked to the template headings of the same name.',
              )
            : t(
                'They will be copied from {fromYear}, with every note to be reviewed again. Rows are then linked to the template headings of the same name.',
                { fromYear: chosen.fromYear },
              )}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        {options.length > 1 && (
          <fieldset className="flex flex-col gap-2 text-start" data-testid="start-source">
            <legend className="mb-1 text-sm font-medium">{t('Start from')}</legend>
            {options.map(option => (
              <label key={option.value} className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name={name}
                  value={option.value}
                  checked={option.value === chosen.value}
                  data-testid={`start-from-${option.value}`}
                  onChange={() => setPicked(option.value)}
                />
                {option.label}
              </label>
            ))}
          </fieldset>
        )}
        {error && (
          // The start still works from what is offered; a later year may be missing from it
          <Alert variant="destructive" className="text-start" data-testid="later-years-error">
            <AlertDescription>
              {t(
                'Could not check which later years have settings, so none of them is offered here: {message}',
                { message: error.message },
              )}
            </AlertDescription>
          </Alert>
        )}
        <Button
          type="button"
          disabled={starting || looking}
          data-testid="start-settings"
          onClick={() => onStart(chosen.fromYear)}
        >
          {t('Start the settings')}
        </Button>
      </EmptyContent>
    </Empty>
  );
}
