import type { ReactElement } from 'react';
import { useLandingContent } from './landing-i18n.js';

/** The names Accounter reads from, set as a quiet static row. No marquee. */
export function LandingTicker(): ReactElement {
  const { content } = useLandingContent();
  const { ticker } = content;

  return (
    <div
      data-pub-tone="paper"
      role="region"
      aria-label={ticker.label}
      className="border-y border-[var(--pub-line)]"
    >
      <div className="pub-container py-4">
        <ul className="flex flex-wrap items-center justify-center gap-x-6 gap-y-1.5">
          {ticker.items.map(item => (
            <li key={item} className="text-sm font-medium text-[var(--pub-fg-3)]">
              {item}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
