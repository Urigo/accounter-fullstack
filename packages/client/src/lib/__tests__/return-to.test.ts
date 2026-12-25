import { beforeEach, describe, expect, it } from 'vitest';
import { forgetReturnTo, keepReturnTo, keptReturnTo, localPath } from '../return-to.js';

beforeEach(() => {
  sessionStorage.clear();
});

describe('localPath', () => {
  it('takes an address inside the app, with its search and hash', () => {
    expect(localPath('/charges?page=2#row')).toBe('/charges?page=2#row');
    expect(localPath('/')).toBe('/');
  });

  it.each([
    'https://elsewhere.example/charges',
    '//elsewhere.example/charges',
    '/\\elsewhere.example',
    '/\t/elsewhere.example',
    '/.//elsewhere.example',
    '/charges/..//elsewhere.example',
    '/.\\/elsewhere.example',
    'javascript:alert(1)',
    'charges',
    '',
    null,
    undefined,
    42,
    `/${'a'.repeat(2000)}`,
  ])('refuses %j, which leads out of the app or nowhere', address => {
    expect(localPath(address)).toBeNull();
  });
});

describe('the address kept while a person is away signing in', () => {
  it('is kept for the tab until it is forgotten', () => {
    keepReturnTo('/reports/vat');
    expect(keptReturnTo()).toBe('/reports/vat');

    forgetReturnTo();
    expect(keptReturnTo()).toBeNull();
  });

  it("gives an invitation's page first, which is what the person came for", () => {
    keepReturnTo('/charges');
    sessionStorage.setItem('auth:invitationReturnTo', '/accept-invitation/abc');

    expect(keptReturnTo()).toBe('/accept-invitation/abc');

    forgetReturnTo();
    expect(keptReturnTo()).toBeNull();
  });

  it('is not used when something else wrote another site there', () => {
    sessionStorage.setItem('auth:returnTo', 'https://elsewhere.example/');

    expect(keptReturnTo()).toBeNull();
  });
});
