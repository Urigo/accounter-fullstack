// @vitest-environment happy-dom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { BaseStepCard } from '../step-base.js';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let cleanup: (() => Promise<void>) | undefined;

afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

async function renderActions(actions: Parameters<typeof BaseStepCard>[0]['actions']) {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <BaseStepCard id="15" title="Step" status="pending" manualData={undefined} actions={actions} />,
    );
  });
  cleanup = () =>
    act(async () => {
      root.unmount();
      container.remove();
    });
  return container;
}

describe('BaseStepCard actions', () => {
  it('renders a link for an available action', async () => {
    const container = await renderActions([
      { label: 'Generate 6111', href: '/reports/shaam-6111?year=2025' },
    ]);
    expect(container.querySelector('a')?.getAttribute('href')).toBe(
      '/reports/shaam-6111?year=2025',
    );
    expect(container.textContent).not.toContain('Not available yet');
  });

  it('renders an unavailable action disabled, with a hint and no link', async () => {
    const container = await renderActions([
      { label: 'Generate 901א', href: '/reports/901a?year=2025', unavailable: true },
    ]);
    expect(container.querySelector('a')).toBeNull();
    const button = container.querySelector('button');
    expect(button?.disabled).toBe(true);
    expect(button?.textContent).toContain('Generate 901א');
    expect(button?.textContent).toContain('Not available yet');
  });

  it('renders no link inside a disabled button for an action with href and disabled', async () => {
    const container = await renderActions([{ label: 'Open', href: '/somewhere', disabled: true }]);
    expect(container.querySelector('a')).toBeNull();
    expect(container.querySelector('button')?.disabled).toBe(true);
    expect(container.textContent).not.toContain('Not available yet');
  });
});
