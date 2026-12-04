import { beforeEach, describe, expect, it } from 'vitest';
import { login, updateCredentials } from '../login-handler.js';
import { createFakePage, logger, type FakePage } from './fake-page.js';

let fake: FakePage;
let events: string[];

beforeEach(() => {
  updateCredentials({ vatNumber: '123456789', userCode: 'user', userPass: 'secret' });
  fake = createFakePage();
  events = [];
  fake.page.goto.mockImplementation(async (url: string) => {
    events.push(`goto ${url}`);
    return null;
  });
  fake.page.locator.mockImplementation((selector: string) => {
    events.push(`locator ${selector}`);
    return fake.locator;
  });
  fake.locator.waitFor.mockImplementation(async () => {
    events.push('wait');
  });
  fake.locator.fill.mockImplementation(async (value: string) => {
    events.push(`fill ${value}`);
  });
  fake.locator.click.mockImplementation(async () => {
    events.push('click');
  });
});

describe('login', () => {
  it('opens the login page, waits for the form, fills the three fields and submits', async () => {
    await login(fake.page as never, logger);

    expect(events).toEqual([
      'goto https://www.misim.gov.il/emdvhmfrt/wLogOnMaam.aspx',
      'locator #LogonMaam1_EmTwbCtlLogonMaam_BtnSubmit',
      'wait',
      'locator #LogonMaam1_EmTwbCtlLogonMaam_TxtMisOsek',
      'fill 123456789',
      'locator #LogonMaam1_EmTwbCtlLogonMaam_TxtKodUser',
      'fill user',
      'locator #LogonMaam1_EmTwbCtlLogonMaam_TxtPassword',
      'fill secret',
      'locator #LogonMaam1_EmTwbCtlLogonMaam_BtnSubmit',
      'click',
    ]);
    expect(fake.page.goto).toHaveBeenCalledWith(expect.any(String), { waitUntil: 'load' });
  });

  it('wraps a navigation failure with the login prefix', async () => {
    fake.page.goto.mockRejectedValue(new Error('net::ERR_FAILED'));

    await expect(login(fake.page as never, logger)).rejects.toThrow('login - net::ERR_FAILED');
    expect(fake.locator.fill).not.toHaveBeenCalled();
  });

  it('wraps a failure to fill the form with the login prefix and does not submit', async () => {
    fake.locator.fill.mockRejectedValue(new Error('detached'));

    await expect(login(fake.page as never, logger)).rejects.toThrow('login - detached');
    expect(fake.locator.click).not.toHaveBeenCalled();
  });
});
