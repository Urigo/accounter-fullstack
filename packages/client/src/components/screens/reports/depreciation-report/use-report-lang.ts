import { useLanguageQueryParam } from '../../../../hooks/use-language-query-param.js';
import { parseReportLang, REPORT_LANG_QUERY_PARAM, type ReportLang } from './i18n.js';

/**
 * The report language, kept in the `lang` URL query param (English when absent).
 *
 * Read from the router on every render, so back/forward and `?lang=he` links stay in sync. Written
 * through the router, but starting from `window.location.search`: the filters component writes its
 * own param with a bare `pushState` the router doesn't see, and building from the router's stale
 * search would drop it.
 */
export function useReportLang(): [ReportLang, (lang: ReportLang) => void] {
  return useLanguageQueryParam<ReportLang>({
    param: REPORT_LANG_QUERY_PARAM,
    defaultValue: 'en',
    parse: parseReportLang,
  });
}
