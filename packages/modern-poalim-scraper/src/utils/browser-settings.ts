/** Browser settings `init()` accepts and passes on to the scrapers that launch their own browser. */
export interface ScraperBrowserSettings {
  headless?: boolean;
  /**
   * The user agent the browser starts from. It is a base, not the final value: the user-agent
   * override rewrites it (`HeadlessChrome` becomes `Chrome`, and a desktop Linux user agent becomes
   * Windows) and derives the client hints (`Sec-CH-UA*`, `navigator.userAgentData`) from the result.
   * That matches the Puppeteer scrapers, where the `--user-agent` launch argument is read back and
   * rewritten the same way (by `userAgentOverride` and the stealth plugin).
   */
  userAgent?: string | undefined;
}
