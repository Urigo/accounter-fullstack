import { describe, expect, it } from 'vitest';
import { CONTENT } from '../landing-content.js';

/**
 * The hero's access note is the first thing a visitor reads about getting in. It has to say the
 * same as the "How to get in" section and the sign-in screen: create a login, then ask.
 */
describe('the hero access note', () => {
  it('tells a visitor to create a login and request a workspace', () => {
    expect(CONTENT.en.hero.accessNote).toMatch(/create a login/i);
    expect(CONTENT.en.hero.accessNote).toMatch(/request a workspace/i);
    expect(CONTENT.he.hero.accessNote).toContain('צרו משתמש');
    expect(CONTENT.he.hero.accessNote).toContain('סביבת עבודה');
  });

  it('does not present the service as invitation-only', () => {
    expect(CONTENT.en.hero.accessNote).not.toMatch(/invitation/i);
    expect(CONTENT.he.hero.accessNote).not.toContain('בהזמנה');
  });
});
