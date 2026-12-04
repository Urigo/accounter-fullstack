/** Browser settings `init()` accepts and passes on to the scrapers that launch their own browser. */
export interface ScraperBrowserSettings {
  headless?: boolean;
  userAgent?: string | undefined;
}
