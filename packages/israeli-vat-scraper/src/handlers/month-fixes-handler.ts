import type { Page } from 'playwright';
import { closePageBrowser, newPageByMonth } from '../utils/browser-util.js';
import { getReportExpansionFixes } from '../utils/evaluation-functions.js';
import { waitForSelectorPlus } from '../utils/page-util.js';
import type { Config, Logger, ReportFixedInvoice } from '../utils/types.js';
import { UserPrompt } from '../utils/user-prompt.js';

export class MonthFixesHandler {
  private config: Config;
  private prompt: UserPrompt;
  private location: string[];
  private index: number;
  private page: Page | null = null;

  constructor(config: Config, prompt: UserPrompt, location: string[], index: number) {
    this.config = config;
    this.prompt = prompt;
    this.location = [...location, 'Fixes'];
    this.index = index;
  }

  public handle = async (logger: Logger): Promise<ReportFixedInvoice[] | undefined> => {
    this.prompt.update(this.location, 'Fetching...', logger);
    try {
      this.page = await newPageByMonth(
        this.config.visibleBrowser,
        this.location[0] as string,
        this.index,
        logger,
      );

      const button = this.page.locator('#ContentUsersPage_lnkHeshboniotBeforeTikun').first();
      const buttonFound = await button.waitFor({ state: 'attached' }).then(
        () => true,
        () => false,
      );

      if (!buttonFound) {
        this.prompt.update(this.location, 'Done - no data found', logger);
        await closePageBrowser(this.page);
        return undefined;
      }

      await button.click();

      // get fixes
      const fixesTable = await waitForSelectorPlus(
        this.page,
        '#ContentUsersPage_DgIskNosfu',
        logger,
      );
      const fixes = await fixesTable.evaluate(getReportExpansionFixes);

      await closePageBrowser(this.page);

      this.prompt.update(this.location, 'Done', logger);
      return fixes;
    } catch (e) {
      this.prompt.addError(this.location, (e as Error)?.message || e, logger);
      await closePageBrowser(this.page);
      return undefined;
    }
  };
}
