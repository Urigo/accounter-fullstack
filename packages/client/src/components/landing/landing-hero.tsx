import type { ReactElement } from 'react';
import { ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils.js';
import { REQUEST_ACCESS_URL, type MockRowTone } from './landing-content.js';
import { useLandingContent } from './landing-i18n.js';
import { ButtonLink, Ltr, RuleLabel, Tag, type TagTone } from './landing-ui.js';

export function LandingHero(): ReactElement {
  const { content } = useLandingContent();
  const { hero } = content;

  return (
    <section id="top" className="relative border-b border-hc-line bg-hc-canvas text-hc-fg">
      <div aria-hidden="true" className="hc-ruled absolute inset-0" />
      <div className="relative mx-auto w-full max-w-6xl px-4 pt-16 pb-20 sm:px-6 lg:pt-24">
        <p className="hc-overline flex items-center gap-2 text-hc-fg-2">
          <span aria-hidden="true" className="size-2 rounded-hc-xs bg-hc-primary" />
          {hero.kicker}
        </p>

        <h1 className="mt-6 font-hc-serif text-4xl leading-tight font-normal text-hc-fg sm:text-6xl lg:text-7xl rtl:font-medium rtl:lg:text-6xl">
          {hero.titleLines.map(line => (
            <span key={line.map(segment => segment.text).join('')} className="block">
              {line.map(segment =>
                segment.mark ? (
                  <mark key={segment.text} className="hc-mark">
                    {segment.text}
                  </mark>
                ) : (
                  segment.text
                ),
              )}
            </span>
          ))}
        </h1>

        <div className="mt-12 grid items-start gap-12 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <p className="font-hc-serif text-xl text-pretty text-hc-fg-2">{hero.subtitle}</p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <ButtonLink href={REQUEST_ACCESS_URL} size="lg">
                {hero.requestAccess}
                <ArrowRight className="rtl:rotate-180" />
              </ButtonLink>
              <ButtonLink href="#how-it-works" variant="secondary" size="lg">
                {hero.seeHow}
              </ButtonLink>
            </div>
          </div>

          <div className="lg:col-span-7">
            <SystemExample />
          </div>
        </div>

        <dl className="mt-16 grid grid-cols-2 gap-x-6 gap-y-8 border-t border-hc-line-emphasis pt-6 lg:grid-cols-4">
          {hero.facts.map(fact => (
            <div key={fact.label} className="flex flex-col-reverse gap-1">
              <dt className="hc-body-dense text-hc-fg-2">{fact.label}</dt>
              <dd className="font-hc-serif text-4xl text-hc-fg">
                <Ltr>{fact.value}</Ltr>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

const ROW_TONES: Record<MockRowTone, TagTone> = {
  ok: 'success',
  ai: 'borage',
  warn: 'warning',
};

/**
 * A static sketch of the daily dashboard: what the system already did overnight
 * and the short list it wants a human for. Decorative — screen readers get the
 * real story from the hero copy.
 */
function SystemExample(): ReactElement {
  const { content } = useLandingContent();
  const { mock } = content;

  return (
    <div aria-hidden="true" className="rounded-hc-lg bg-hc-raised p-5 shadow-hc-panel">
      <div className="flex items-center justify-between gap-3">
        <span className="hc-heading text-hc-fg">{mock.title}</span>
        <span className="hc-label flex items-center gap-1.5 text-hc-success">
          <span className="size-1.5 rounded-full bg-current" />
          {mock.sync}
        </span>
      </div>

      <div className="mt-4 grid grid-cols-3 divide-x divide-hc-line border-y border-hc-line rtl:divide-x-reverse">
        {mock.stats.map(stat => (
          <div key={stat.label} className="px-3 py-3 first:ps-0 last:pe-0">
            {/* LTR so "+₪…" renders correctly, but aligned to the reading side. */}
            <div className="font-hc-serif text-xl text-hc-fg sm:text-2xl rtl:text-right" dir="ltr">
              {stat.value}
            </div>
            <div className="hc-label mt-1 font-normal text-hc-fg-3">{stat.label}</div>
          </div>
        ))}
      </div>

      <div className="mt-5">
        <RuleLabel>{mock.pipeTitle}</RuleLabel>
        <ul className="mt-3 flex flex-col gap-2">
          {mock.rows.map(row => (
            <li key={row.text} className="hc-body-dense flex items-center gap-2.5 text-hc-fg-2">
              <Tag tone={ROW_TONES[row.tone]} className="w-18 justify-center font-medium">
                {row.tag}
              </Tag>
              {row.text}
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-5">
        <RuleLabel meta={<Ltr>{mock.queue.length}</Ltr>}>{mock.queueTitle}</RuleLabel>
        <ul className="mt-3 flex flex-col gap-2">
          {mock.queue.map((item, index) => (
            <li
              key={item.text}
              className={cn(
                'hc-body-dense flex items-center justify-between gap-3 rounded-hc-md px-3 py-2 text-hc-fg',
                index === 0
                  ? 'bg-hc-selected inset-ring inset-ring-hc-accent-edge'
                  : 'bg-hc-inset inset-ring inset-ring-hc-line-subtle',
              )}
            >
              <span>{item.text}</span>
              <span
                className={cn(
                  'hc-label flex h-6 shrink-0 items-center rounded-hc-sm px-2',
                  index === 0
                    ? 'bg-hc-primary text-hc-on-primary inset-ring inset-ring-hc-primary-edge'
                    : 'bg-hc-surface text-hc-fg inset-ring inset-ring-hc-line',
                )}
              >
                {item.action}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
