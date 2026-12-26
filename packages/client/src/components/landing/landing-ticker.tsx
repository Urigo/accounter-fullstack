import type { CSSProperties, ReactElement } from 'react';
import { BadgeCheck, CreditCard, FileCheck2, Landmark } from 'lucide-react';
import { useInView } from '../public/use-in-view.js';
import type { TickerKind } from './landing-content.js';
import { useLandingContent } from './landing-i18n.js';

const KIND_ICONS: Record<TickerKind, typeof Landmark> = {
  bank: Landmark,
  card: CreditCard,
  form: FileCheck2,
  licence: BadgeCheck,
};

/** The names Accounter reads from, as a Penny-style grid of white tiles with small line icons. */
export function LandingTicker(): ReactElement {
  const { content } = useLandingContent();
  const { ticker } = content;
  const { ref, inView } = useInView<HTMLUListElement>();

  return (
    <section
      data-pub-tone="mist"
      aria-labelledby="integrations-strip-title"
      className="border-t border-[var(--pub-line)] py-16 sm:py-20 lg:py-24"
    >
      <div className="pub-container">
        <h2
          id="integrations-strip-title"
          className="pub-h2 mx-auto max-w-4xl text-center text-[var(--pub-fg)]"
        >
          {ticker.heading}
        </h2>

        <ul
          ref={ref}
          className={`pub-tiles relative mt-10 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 ${
            inView ? 'is-in' : ''
          }`}
        >
          {ticker.items.map((item, index) => {
            const Icon = KIND_ICONS[item.kind];
            return (
              <li
                key={item.label}
                style={
                  {
                    '--i': index,
                    '--dir': index % 2 === 0 ? 1 : -1,
                  } as CSSProperties
                }
                className="flex min-h-16 items-center justify-center rounded-[16px] border border-[var(--pub-line)] bg-[var(--pub-bg-2)] px-4 py-3 text-center text-sm font-semibold text-[var(--pub-fg)] shadow-[0_1px_2px_rgb(10_13_18/0.03)]"
              >
                <span className="inline-flex items-center gap-2">
                  <Icon
                    className="size-4 shrink-0 text-[var(--pub-accent-fg)]"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  <span>{item.label}</span>
                </span>
              </li>
            );
          })}
        </ul>

        <p className="mx-auto mt-8 max-w-xl text-center text-sm leading-relaxed text-[var(--pub-fg-2)]">
          {ticker.note}
        </p>
      </div>
    </section>
  );
}
