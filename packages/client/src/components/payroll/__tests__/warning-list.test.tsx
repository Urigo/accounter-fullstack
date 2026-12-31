import { describe, expect, it } from 'vitest';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { WarningList } from '../warning-list.js';

describe('WarningList', () => {
  it('shows each warning as it is, with its months in one piece', () => {
    const warnings = ['Nothing is paid for 2026-11, 2026-12.', 'The rate has changed.'];
    const { container } = renderWithRouter(<WarningList warnings={warnings} />);
    expect([...container.querySelectorAll('li')].map(item => item.textContent)).toEqual(warnings);
    expect(
      [...container.querySelectorAll('.whitespace-nowrap')].map(month => month.textContent),
    ).toEqual(['2026-11', '2026-12']);
  });

  it('is not there when there is nothing to warn of', () => {
    const { container } = renderWithRouter(<WarningList warnings={[]} />);
    expect(container.querySelector('ul')).toBeNull();
  });
});
