import type { ReactElement } from 'react';
import { t } from '../../../../i18n/index.js';
import { serverText } from '../../../../i18n/server-text.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { Button } from '../../../ui/button.js';
import { settingText, type MergeConflict } from './settings-merge.js';
import { referenceProblems } from './settings-references.js';
import type { StatementsSettings } from './settings-types.js';

/** The section of the editor a setting is typed in, by its first property */
function sectionLabel(property: string | undefined): string {
  switch (property) {
    case 'retainedEarnings':
      return t('Retained earnings');
    case 'priorOverrides':
      return t('Prior year');
    case 'approval':
    case 'auditorReport':
    case 'company':
      return t('Signing');
    case 'titles':
    case 'texts':
    case 'zeroText':
      return t('Wording');
    default:
      return t('Settings');
  }
}

/** Where a conflict is, as the person knows the place: the note, or the row of a statement */
function placeLabel(path: readonly string[], settings: StatementsSettings): string {
  const [property, first, second] = path;
  if (property === 'notes') {
    const title = settings.notes.find(note => note.key === first)?.title;
    return title ? t('Note: {title}', { title }) : t('Notes');
  }
  if (property === 'statements' && (first === 'balanceSheet' || first === 'profitAndLoss')) {
    const statement = first === 'balanceSheet' ? t('Balance sheet') : t('Profit and loss');
    const label = settings.statements[first].find(row => row.key === second)?.label;
    return label ? `${statement}: ${label}` : statement;
  }
  return sectionLabel(property);
}

function outcome({ kind, other }: MergeConflict): string {
  if (kind === 'removed-here') {
    return t('You removed it and they changed it, so it was kept with their change.');
  }
  if (kind === 'removed-there') {
    return t('They removed it and you changed it, so it was kept with your change.');
  }
  if (kind === 'used-there') {
    return t('You removed it and their changes use it, so it was kept.');
  }
  if (kind === 'used-here') {
    return t('They removed it and your changes use it, so it was kept.');
  }
  const text = settingText(other);
  return text
    ? t('Yours stayed. They have: {text}', { text })
    : t('Yours stayed. They left it empty.');
}

type Props = {
  conflicts: readonly MergeConflict[];
  /** The draft the changes were added to */
  settings: StatementsSettings;
  dirty: boolean;
  onClose: () => void;
};

/**
 * Said after someone else's saved changes were added to the draft: what came of it, and the text of
 * theirs that gave way to the person's own, so that nothing is dropped without being shown.
 */
export function MergedNotice({ conflicts, settings, dirty, onClose }: Props): ReactElement {
  // Two changes that are right each on its own can contradict each other: said until it is mended
  const problems = referenceProblems(settings);
  return (
    <Alert data-testid="settings-merged">
      <AlertTitle>{t('The saved changes were added to yours')}</AlertTitle>
      <AlertDescription>
        {dirty && <p>{t('Check the settings and save them: nothing is saved yet.')}</p>}
        {problems.length > 0 && (
          <>
            <p className="text-red-700">
              {t('Together the changes do not add up. Fix this before you save:')}
            </p>
            <ul className="list-disc ps-5 text-red-700" data-testid="merge-problems">
              {problems.map(problem => (
                <li key={problem}>{serverText(problem)}</li>
              ))}
            </ul>
          </>
        )}
        {conflicts.length > 0 && (
          <>
            <p>
              {t(
                'In these places both of you made a change. Copy what you need from here before you close this.',
              )}
            </p>
            <ul className="list-disc ps-5" data-testid="merge-conflicts">
              {conflicts.map((conflict, at) => (
                <li key={at}>
                  <bdi dir="auto" className="font-medium">
                    {placeLabel(conflict.path, settings)}
                  </bdi>
                  <p dir="auto" className="whitespace-pre-wrap">
                    {outcome(conflict)}
                  </p>
                </li>
              ))}
            </ul>
          </>
        )}
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="mt-2 w-fit"
          data-testid="close-merged"
          onClick={onClose}
        >
          {t('Close')}
        </Button>
      </AlertDescription>
    </Alert>
  );
}
