// @vitest-environment happy-dom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { BaseStepCard } from '../step-base.js';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

async function renderActions(actions: Parameters<typeof BaseStepCard>[0]['actions']) {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <BaseStepCard
        id="15"
        title="Step"
        status="pending"
        manualData={undefined}
        actions={actions}
      />,
    );
  });
  return {
    container,
    cleanup: () =>
      act(async () => {
        root.unmount();
        container.remove();
      }),
  };
}

describe('BaseStepCard actions', () => {
  it('renders a link for an available action', async () => {
    const { container, cleanup } = await renderActions([
      { label: 'Generate 6111', href: '/reports/shaam-6111?year=2025' },
    ]);
    const link = container.querySelector('a');
    expect(link?.getAttribute('href')).toBe('/reports/shaam-6111?year=2025');
    expect(container.textContent).not.toContain('Not available yet');
    await cleanup();
  });

  it('renders an unavailable action disabled, with a hint and no link', async () => {
    const { container, cleanup } = await renderActions([
      { label: 'Generate 901א', href: '/reports/901a?year=2025', unavailable: true },
    ]);
    expect(container.querySelector('a')).toBeNull();
    const button = container.querySelector('button');
    expect(button?.disabled).toBe(true);
    expect(button?.textContent).toContain('Generate 901א');
    expect(button?.textContent).toContain('Not available yet');
    await cleanup();
  });
});
