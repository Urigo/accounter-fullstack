import type { ReactElement } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { ROADMAP_URL, type RoadmapStatus } from './landing-content.js';
import { useLandingContent } from './landing-i18n.js';
import { LandingIntro, LandingSection } from './landing-ui.js';

const STATUSES: RoadmapStatus[] = ['building', 'planned'];

/** Not shipped yet. Each item says whether work has started, so nothing here reads as a promise. */
export function LandingRoadmap(): ReactElement {
  const { content } = useLandingContent();
  const { roadmap } = content;

  return (
    <LandingSection id="roadmap" tone="paper">
      <LandingIntro heading={roadmap.heading} />

      <div className="mt-10 grid gap-x-12 gap-y-10 lg:mt-14 lg:grid-cols-2">
        {STATUSES.map(status => {
          const items = roadmap.items.filter(item => item.status === status);
          return (
            <div key={status}>
              <div className="flex items-center gap-2.5 border-b border-[var(--pub-line)] pb-3">
                <span
                  aria-hidden="true"
                  className={
                    status === 'building'
                      ? 'size-2 rounded-full bg-[var(--pub-accent)]'
                      : 'size-2 rounded-full border border-[var(--pub-line-strong)]'
                  }
                />
                <h3 className="text-base font-semibold text-[var(--pub-fg)]">
                  {roadmap.statusLabels[status]}
                </h3>
              </div>
              <ul>
                {items.map(item => (
                  <li key={item.title} className="border-b border-[var(--pub-line)] py-4">
                    <h4 className="text-base font-semibold text-[var(--pub-fg)]">{item.title}</h4>
                    <p className="mt-1.5 text-sm leading-relaxed text-[var(--pub-fg-2)]">
                      {item.description}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      <a
        href={ROADMAP_URL}
        target="_blank"
        rel="noreferrer"
        className="pub-link mt-10 inline-flex items-center gap-1.5 text-sm font-medium"
      >
        {roadmap.follow}
        <ArrowUpRight className="size-3.5 rtl:-scale-x-100" aria-hidden="true" />
      </a>
    </LandingSection>
  );
}
