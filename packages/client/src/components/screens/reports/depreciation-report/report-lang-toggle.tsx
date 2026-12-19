import type { ReactElement } from 'react';
import {
  ReportLangToggle as SharedReportLangToggle,
  type ReportLangOption,
} from '../../../ui/report-lang-toggle.js';
import type { ReportLang } from './i18n.js';

const OPTIONS: readonly ReportLangOption<ReportLang>[] = [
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
  return <SharedReportLangToggle lang={lang} setLang={setLang} options={OPTIONS} label={label} />;
}
