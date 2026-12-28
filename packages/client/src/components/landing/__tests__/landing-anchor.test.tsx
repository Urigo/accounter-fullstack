// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { LandingPage } from '../index.js';
import { LANDING_ACCESS_ANCHOR } from '../landing-anchors.js';

vi.mock('@auth0/auth0-react', () => ({
  useAuth0: () => ({ loginWithRedirect: vi.fn(() => Promise.resolve()) }),
}));

vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light', setTheme: vi.fn() }),
}));

/** The ids of the elements the page scrolled to, in order. */
const scrolledTo: string[] = [];
const originalScrollIntoView = Element.prototype.scrollIntoView;

describe('arriving at a section of the landing page', () => {
  beforeEach(() => {
    scrolledTo.length = 0;
    Element.prototype.scrollIntoView = function scrollIntoView(this: Element): void {
      scrolledTo.push(this.id);
    };
  });

  afterEach(() => {
    Element.prototype.scrollIntoView = originalScrollIntoView;
    window.location.hash = '';
  });

  it.each(['/', '/en'])('has the section other screens link to, at %s', address => {
    const { container } = renderWithRouter(<LandingPage />, { initialEntries: [address] });

    expect(container.querySelector(`[id="${LANDING_ACCESS_ANCHOR}"]`)).not.toBeNull();
  });

  it('scrolls to the section in the address, which the browser looked for before the page was drawn', () => {
    window.location.hash = `#${LANDING_ACCESS_ANCHOR}`;
    renderWithRouter(<LandingPage />, { initialEntries: [`/en#${LANDING_ACCESS_ANCHOR}`] });

    expect(scrolledTo).toEqual([LANDING_ACCESS_ANCHOR]);
  });

  it('stays at the top without one, and with one the page does not have', () => {
    renderWithRouter(<LandingPage />, { initialEntries: ['/en'] });
    expect(scrolledTo).toEqual([]);

    window.location.hash = '#no-such-section';
    renderWithRouter(<LandingPage />, { initialEntries: ['/en#no-such-section'] });
    expect(scrolledTo).toEqual([]);
  });
});
