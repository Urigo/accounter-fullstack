import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { SwiftStatusBadge } from '../swift-status-badge.js';

let container: HTMLDivElement;

function render(state: Parameters<typeof SwiftStatusBadge>[0]['status']['state']) {
  container = document.createElement('div');
  document.body.append(container);
  act(() => {
    createRoot(container).render(
      <SwiftStatusBadge status={{ state, description: 'bank description' }} />,
    );
  });
  return container;
}

afterEach(() => container?.remove());

describe('SwiftStatusBadge', () => {
  it.each([
    ['PENDING', 'Transfer pending'],
    ['AWAITING_FOREIGN_BANK', 'Awaiting foreign bank'],
    ['CANCELLED', 'Transfer cancelled'],
  ] as const)('labels %s', (state, label) => {
    const badge = render(state).firstElementChild;
    expect(badge?.textContent).toBe(label);
    expect(badge?.getAttribute('title')).toBe('bank description');
  });

  it('shows nothing for a completed transfer', () => {
    expect(render('DONE').textContent).toBe('');
  });
});
