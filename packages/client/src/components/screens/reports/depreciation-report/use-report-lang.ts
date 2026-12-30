import { useLocation, useNavigate } from 'react-router';
import { language } from '../../../../i18n/index.js';
import { parseReportLang, REPORT_LANG_QUERY_PARAM, type ReportLang } from './i18n.js';

/**
 * The report language, kept in the `lang` URL query param (the interface's language
 * when absent).
 *
 * Read from the router on every render, so back/forward and `?lang=he` links stay in sync. Written
 * through the router, but starting from `window.location.search`: the filters component writes its
 * own param with a bare `pushState` the router doesn't see, and building from the router's stale
 * search would drop it.
 */
export function useReportLang(): [ReportLang, (lang: ReportLang) => void] {
  const { search } = useLocation();
  const navigate = useNavigate();
  const lang = parseReportLang(new URLSearchParams(search).get(REPORT_LANG_QUERY_PARAM));

  const setLang = (newLang: ReportLang): void => {
    const params = new URLSearchParams(window.location.search);
    // The interface's language is the default: keep it out of the URL
    if (newLang === language) {
      params.delete(REPORT_LANG_QUERY_PARAM);
    } else {
      params.set(REPORT_LANG_QUERY_PARAM, newLang);
    }
    const next = params.toString();
    void navigate({ search: next ? `?${next}` : '' }, { replace: true, preventScrollReset: true });
  };

  return [lang, setLang];
}
