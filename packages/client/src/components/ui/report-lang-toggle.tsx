import type { ReactElement } from 'react';
import { Button } from './button.js';

export type ReportLangOption<Lang extends string> = {
  value: Lang;
  label: string;
  /** BCP 47 language tag applied to the button text */
  lang?: string;
};

type Props<Lang extends string> = {
  lang: Lang;
  setLang: (lang: Lang) => void;
  options: readonly ReportLangOption<Lang>[];
  /** Accessible name of the group */
  label: string;
  /** Overrides the default `flex print:hidden` layout classes */
  className?: string;
};

/**
 * A language switch for report screens, generic over the language codes a report uses. The
 * options are supplied by the caller so each report keeps its own labels and languages.
 */
export function ReportLangToggle<Lang extends string>({
  lang,
  setLang,
  options,
  label,
  className = 'flex print:hidden',
}: Props<Lang>): ReactElement {
  return (
    <div role="group" aria-label={label} className={className}>
      {options.map((option, index) => (
        <Button
          key={option.value}
          type="button"
          size="sm"
          variant={lang === option.value ? 'default' : 'outline'}
          aria-pressed={lang === option.value}
          lang={option.lang}
          className={index === 0 ? 'rounded-e-none' : 'rounded-s-none border-s-0'}
          onClick={() => setLang(option.value)}
        >
          {option.label}
        </Button>
      ))}
    </div>
  );
}
