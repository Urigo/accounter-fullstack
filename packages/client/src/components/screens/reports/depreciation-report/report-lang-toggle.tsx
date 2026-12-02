import type { ReactElement } from 'react';
import { Button } from '../../../ui/button.js';
import type { ReportLang } from './i18n.js';

const OPTIONS: { value: ReportLang; label: string; lang: string }[] = [
  { value: 'en', label: 'EN', lang: 'en' },
  { value: 'he', label: 'עב', lang: 'he' },
];

type Props = {
  lang: ReportLang;
  setLang: (lang: ReportLang) => void;
  /** Accessible name of the group */
  label: string;
};

/** EN | עב switch for the report's on-screen language; screen only */
export function ReportLangToggle({ lang, setLang, label }: Props): ReactElement {
  return (
    <div role="group" aria-label={label} className="flex print:hidden">
      {OPTIONS.map((option, index) => (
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
