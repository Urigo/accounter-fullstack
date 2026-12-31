import type { ReactElement } from 'react';
import { t } from '../../../../i18n/index.js';
import { Button } from '../../../ui/button.js';
import type { FormVersion } from './use-form-year.js';

/** Chooses between the draft and the final copy of a finalized year */
export function VersionSwitch({
  label,
  view,
  onChoose,
}: {
  /** What is chosen, for a screen reader */
  label: string;
  view: FormVersion;
  onChoose: (version: FormVersion) => void;
}): ReactElement {
  return (
    <div
      role="group"
      aria-label={label}
      className="me-auto inline-flex rounded-lg bg-gray-100 p-[3px]"
      data-testid="version-switch"
    >
      {(
        [
          ['DRAFT', t('Draft')],
          ['FINAL', t('Final')],
        ] as const
      ).map(([version, caption]) => (
        <Button
          key={version}
          type="button"
          size="sm"
          variant={view === version ? 'outline' : 'ghost'}
          aria-pressed={view === version}
          data-version={version}
          onClick={() => onChoose(version)}
        >
          {caption}
        </Button>
      ))}
    </div>
  );
}
