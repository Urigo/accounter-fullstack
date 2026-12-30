import { staleDatesIn } from '../../tax-adjustment-document/helpers/stale-dates.helper.js';
import type { StatementRow, StatementsSettings } from './settings.helper.js';
import type { StatementsInput } from './statements-computation.helper.js';
import type { StatementsPresentation } from './statements-presentation.helper.js';
import { fillVariables, textVariables, type TextVariables } from './statements-text.helper.js';

/**
 * The short texts of the settings that print as they are typed: the labels of the rows, the titles
 * of the notes, the captions, the line under each statement and the remarks. They take the same
 * variables as the texts of the notes, so that settings copied to another year name that year.
 */

/** What the variables of the texts stand for in the statements of `input`. */
export function variablesOf({ settings, company, year }: StatementsInput): TextVariables {
  return textVariables({
    company: settings.company.nameOverride?.trim() || company.name,
    year,
    approvalDate: settings.approval.date,
  });
}

/** Every text of a record filled; what the settings leave out stays out. */
function filledValues<T extends Record<string, string | undefined>>(
  texts: T,
  fill: (text: string) => string,
): T {
  return Object.fromEntries(
    Object.entries(texts).map(([key, text]) => [key, text === undefined ? text : fill(text)]),
  ) as T;
}

/**
 * The settings with the variables of their short texts filled in. The bodies of the notes, their
 * tables and the auditor's report are left as typed: they are filled when they are laid out.
 */
export function fillWording(
  settings: StatementsSettings,
  variables: TextVariables,
): StatementsSettings {
  const fill = (text: string): string => fillVariables(text, variables).text;
  const fillLabels = <T extends { label: string; labelWhenNegative?: string }>(row: T): T => ({
    ...row,
    label: fill(row.label),
    ...(row.labelWhenNegative === undefined
      ? {}
      : { labelWhenNegative: fill(row.labelWhenNegative) }),
  });
  const fillRow = (row: StatementRow): StatementRow =>
    row.kind === 'item' && row.noteRows
      ? { ...fillLabels(row), noteRows: row.noteRows.map(fillLabels) }
      : fillLabels(row);
  const {
    statements,
    retainedEarnings,
    notes,
    auditorReport,
    approval,
    priorOverrides,
    titles,
    texts,
  } = settings;
  return {
    ...settings,
    statements: {
      balanceSheet: statements.balanceSheet.map(fillRow),
      profitAndLoss: statements.profitAndLoss.map(fillRow),
    },
    retainedEarnings: retainedEarnings && {
      ...retainedEarnings,
      title: fill(retainedEarnings.title),
      labels: filledValues(retainedEarnings.labels, fill),
    },
    notes: notes.map(note => ({ ...note, title: fill(note.title) })),
    auditorReport: {
      ...auditorReport,
      title: fill(auditorReport.title),
      signerName: fill(auditorReport.signerName),
      signerTitle: fill(auditorReport.signerTitle),
    },
    approval: {
      ...approval,
      signatories: approval.signatories.map(({ name, title }) => ({
        name: fill(name),
        title: fill(title),
      })),
    },
    priorOverrides: Object.fromEntries(
      Object.entries(priorOverrides).map(([key, override]) => [
        key,
        override.remark === undefined ? override : { ...override, remark: fill(override.remark) },
      ]),
    ),
    ...(titles ? { titles: filledValues(titles, fill) } : {}),
    ...(texts ? { texts: filledValues(texts, fill) } : {}),
  };
}

const VARIABLE = /\{\{[^{}]*\}\}/g;

/**
 * The captions of the settings that print. The title of the notes section and the line that names
 * the notes print only when a note does; `note` also heads the note column of the statements,
 * which prints either way.
 */
function printedCaptions(settings: StatementsSettings, hasNotes: boolean): string[] {
  const { notes, ...others } = settings.titles ?? {};
  return [
    ...Object.values(others),
    ...(hasNotes ? [notes, settings.texts?.integralNotesLine] : []),
  ].filter(caption => caption !== undefined);
}

/** The names and titles of who signs the statements and, when it prints, the auditor's report. */
const signers = (settings: StatementsSettings, hasAuditorReport: boolean): string[] => [
  ...settings.approval.signatories.flatMap(({ name, title }) => [name, title]),
  ...(hasAuditorReport
    ? [settings.auditorReport.signerName, settings.auditorReport.signerTitle]
    : []),
];

const distinct = <T>(values: readonly T[]): T[] => [...new Set(values)];

/**
 * The variables that are still in the short texts as they print, each with the text it is in: a
 * variable with no value stays as it was written.
 *
 * @param filled the settings after `fillWording`
 */
export function unresolvedInWording(
  filled: StatementsSettings,
  presentation: StatementsPresentation,
): { text: string; variable: string }[] {
  const { balanceSheet, profitAndLoss, retainedEarnings, notes, auditorReport, footnotes } =
    presentation;
  const printed = [
    ...printedCaptions(filled, notes.length > 0),
    ...[...balanceSheet.rows, ...profitAndLoss.rows].map(row => row.label),
    ...(retainedEarnings
      ? [retainedEarnings.title, ...retainedEarnings.rows.map(row => row.label)]
      : []),
    ...notes.flatMap(note => [
      note.title,
      ...note.blocks.flatMap(block =>
        block.type === 'breakdown' ? block.rows.map(row => row.label) : [],
      ),
    ]),
    ...(auditorReport ? [auditorReport.title] : []),
    ...signers(filled, auditorReport !== null),
    ...footnotes.map(footnote => footnote.text),
  ];
  return distinct(printed).flatMap(text =>
    distinct(text.match(VARIABLE) ?? []).map(variable => ({ text, variable })),
  );
}

/** Where a text of the statements is: in a note, in the auditor's report, or a text of its own. */
type TextPlace =
  { kind: 'note'; title: string } | { kind: 'auditorReport' } | { kind: 'text'; text: string };

/**
 * The years and dates a person typed into the texts that print, other than the year of the
 * statements, by the place they are in. The prior year is one of them: typed, it is right this
 * year and wrong in the settings copied to the next.
 *
 * @param typed the settings as they are stored, before `fillWording`
 */
export function typedYearsIn(
  typed: StatementsSettings,
  presentation: StatementsPresentation,
  year: number,
): { place: TextPlace; years: string[] }[] {
  const yearsIn = (texts: readonly string[]): string[] =>
    distinct(texts.flatMap(text => staleDatesIn(text, year)));
  const { printedKeys, printedNotes } = presentation;

  const labels = [...typed.statements.balanceSheet, ...typed.statements.profitAndLoss]
    .flatMap(row => [row, ...(row.kind === 'item' ? (row.noteRows ?? []) : [])])
    .filter(row => printedKeys.has(row.key))
    .flatMap(row => [row.label, ('labelWhenNegative' in row && row.labelWhenNegative) || '']);
  const { retainedEarnings } = typed;
  const texts = distinct([
    ...printedCaptions(typed, printedNotes.length > 0),
    ...labels,
    ...(retainedEarnings
      ? [retainedEarnings.title, ...Object.values(retainedEarnings.labels)]
      : []),
    ...signers(typed, presentation.auditorReport !== null),
    // the remarks that print as footnotes
    ...presentation.priorRows
      .filter(row => row.source === 'override' && printedKeys.has(row.key))
      .map(row => typed.priorOverrides[row.key]?.remark ?? ''),
  ]);

  const typedNotes = new Map(typed.notes.map(note => [note.key, note]));
  return [
    ...printedNotes.map(({ key, title }) => {
      const note = typedNotes.get(key);
      return {
        place: { kind: 'note' as const, title },
        years: yearsIn([
          note?.title ?? '',
          ...(note?.blocks ?? []).flatMap(block => {
            switch (block.type) {
              case 'text':
                return [block.body];
              case 'table':
                return [
                  ...(block.headerGroups ?? []).map(group => group.label),
                  ...block.columns,
                  ...block.rows.flat(),
                ];
              case 'breakdown':
                return [];
            }
          }),
        ]),
      };
    }),
    ...(presentation.auditorReport
      ? [
          {
            place: { kind: 'auditorReport' as const },
            years: yearsIn([typed.auditorReport.title, typed.auditorReport.body]),
          },
        ]
      : []),
    ...texts.map(text => ({ place: { kind: 'text' as const, text }, years: yearsIn([text]) })),
  ].filter(({ years }) => years.length > 0);
}
