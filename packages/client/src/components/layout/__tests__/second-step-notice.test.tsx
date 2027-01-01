import { expect, it, vi } from 'vitest';
import { ROUTES } from '../../../router/routes.js';
import { control } from '../../../test-utils/forms.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { SecondStepNotice } from '../second-step-notice.js';

const { viewer } = vi.hoisted(() => ({ viewer: { current: null as object | null } }));
vi.mock('../../../hooks/use-viewer.js', () => ({
  useSessionViewer: () => ({ viewer: viewer.current, fetching: false }),
}));

const open = (current: object | null): HTMLDivElement => {
  viewer.current = current;
  return renderWithRouter(<SecondStepNotice />).container;
};

it('tells whoever has no second step yet from when they need one, and where to set it up', () => {
  const container = open({ secondStepDue: '2030-01-31T12:00:00.000Z' });

  expect(container.textContent).toContain('From January 31, 2030, signing in takes two steps.');
  expect(control(container, 'Set it up now')?.getAttribute('href')).toBe(ROUTES.ACCOUNT);
});

it('says nothing to anybody else', () => {
  expect(open({ secondStepDue: null }).textContent).toBe('');
  expect(open(null).textContent).toBe('');
});
