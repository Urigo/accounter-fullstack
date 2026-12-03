import type { Page } from 'playwright';
import { waitForSelectorPlus } from '../utils/page-util.js';
import type { Logger, UserCredentials } from '../utils/types.js';

const _creds: UserCredentials = {
  vatNumber: '',
  userCode: '',
  userPass: '',
};

export const getEnvCredentials = (): UserCredentials => {
  return {
    vatNumber: process.env['VAT_NUM'] as string,
    userCode: process.env['USER_CODE'] as string,
    userPass: process.env['USER_PASS'] as string,
  };
};

export const updateCredentials = (credentials: UserCredentials): void => {
  _creds.vatNumber = credentials.vatNumber;
  _creds.userCode = credentials.userCode;
  _creds.userPass = credentials.userPass;
};

export const login = async (page: Page, logger: Logger): Promise<void> => {
  try {
    await page.goto('https://www.misim.gov.il/emdvhmfrt/wLogOnMaam.aspx', {
      waitUntil: 'load',
    });
    await waitForSelectorPlus(page, '#LogonMaam1_EmTwbCtlLogonMaam_BtnSubmit', logger);

    await page.locator('#LogonMaam1_EmTwbCtlLogonMaam_TxtMisOsek').first().fill(_creds.vatNumber);

    await page.locator('#LogonMaam1_EmTwbCtlLogonMaam_TxtKodUser').first().fill(_creds.userCode);

    await page.locator('#LogonMaam1_EmTwbCtlLogonMaam_TxtPassword').first().fill(_creds.userPass);

    await page.locator('#LogonMaam1_EmTwbCtlLogonMaam_BtnSubmit').first().click();

    return;
  } catch (e) {
    throw new Error(`login - ${(e as Error)?.message || e}`, { cause: e });
  }
};
