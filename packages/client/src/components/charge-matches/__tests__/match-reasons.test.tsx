// @vitest-environment happy-dom

import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { MatchReasons } from '../match-reasons.js';

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT?: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

async function renderReasons(reasons: string[]) {
  const container = document.createElement('div');
  document.body.append(container);

  let root: Root | null = null;
  await act(async () => {
    root = createRoot(container);
    root.render(React.createElement(MatchReasons, { reasons }));
    await Promise.resolve();
  });

  const cleanup = async () => {
    await act(async () => {
      root?.unmount();
      await Promise.resolve();
    });
    container.remove();
  };

  return { container, cleanup };
}

const labels = (container: HTMLElement) =>
  [...container.querySelectorAll('li')].map(item => item.textContent);

describe('MatchReasons', () => {
  it('shows one badge per reason, the document number first', async () => {
    const { container, cleanup } = await renderReasons([
      'AMOUNT_BEFORE_FEES',
      'SAME_BUSINESS',
      'DOCUMENT_NUMBER',
    ]);

    expect(labels(container)).toEqual([
      'Document number in the payment details',
      'Same amount before bank fees',
      'Same business',
    ]);

    await cleanup();
  });

  it('skips a reason it does not know', async () => {
    const { container, cleanup } = await renderReasons(['SAME_AMOUNT', 'A_NEWER_REASON']);

    expect(labels(container)).toEqual(['Same amount']);

    await cleanup();
  });

  it('renders nothing without reasons', async () => {
    const { container, cleanup } = await renderReasons([]);

    expect(container.querySelector('[data-testid="match-reasons"]')).toBeNull();

    await cleanup();
  });
});
