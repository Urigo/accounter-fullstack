import { t } from '../../../i18n/index.js';

/** What to call a browser the person signed in on, as far as the server could tell. */
export function browserName({
  browser,
  system,
}: {
  readonly browser: string | null | undefined;
  readonly system: string | null | undefined;
}): string {
  return browser && system
    ? t('{browser} on {system}', { browser, system })
    : (browser ?? system ?? t('Unknown browser'));
}
