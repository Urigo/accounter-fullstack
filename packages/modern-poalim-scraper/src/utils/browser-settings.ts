/** Browser settings `init()` accepts: they apply to the one browser its scrapers share. */
export interface ScraperBrowserSettings {
  headless?: boolean;
  /**
   * The user agent the browser starts from. It is a base, not the final value: the user-agent
   * override rewrites it (`HeadlessChrome` becomes `Chrome`, and a desktop Linux user agent becomes
   * Windows) and derives the client hints (`Sec-CH-UA*`, `navigator.userAgentData`) from the result.
   * When none is set, the browser's default one is synthesized from its version and the platform
   * (`defaultChromeUserAgent`) and rewritten the same way.
   */
  userAgent?: string | undefined;
}
