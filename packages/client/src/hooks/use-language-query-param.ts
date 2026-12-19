import { useLocation, useNavigate } from 'react-router-dom';

export type LanguageQueryParamConfig<Lang extends string> = {
  /** Query parameter holding the language */
  param: string;
  /** Value used when the param is absent or invalid */
  defaultValue: Lang;
  /** Parses a raw query param value; anything unrecognised returns `defaultValue` */
  parse: (value: string | null | undefined) => Lang;
  /** Language values kept out of the URL; defaults to `[defaultValue]` */
  omitValues?: readonly Lang[];
};

/**
 * A screen language kept in a URL query param.
 *
 * Read from the router on every render, so back/forward and links with the param stay in sync.
 * Written through the router, but starting from `window.location.search` so a param written with a
 * bare `pushState` by another component (e.g. report filters) is not dropped.
 */
export function useLanguageQueryParam<Lang extends string>({
  param,
  defaultValue,
  parse,
  omitValues = [defaultValue],
}: LanguageQueryParamConfig<Lang>): [Lang, (lang: Lang) => void] {
  const { search } = useLocation();
  const navigate = useNavigate();
  const lang = parse(new URLSearchParams(search).get(param));

  const setLang = (newLang: Lang): void => {
    const params = new URLSearchParams(window.location.search);
    if (omitValues.includes(newLang)) {
      params.delete(param);
    } else {
      params.set(param, newLang);
    }
    const next = params.toString();
    void navigate({ search: next ? `?${next}` : '' }, { replace: true, preventScrollReset: true });
  };

  return [lang, setLang];
}
