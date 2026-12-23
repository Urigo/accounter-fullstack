import type { ReactElement } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { ROADMAP_URL, type RoadmapStatus } from './landing-content.js';
import { useLandingContent } from './landing-i18n.js';
import { Ltr, RuleLabel, Section, SectionHeading } from './landing-ui.js';

const STATUSES: RoadmapStatus[] = ['building', 'planned'];

/** Not shipped yet. Each item says whether work has started, so nothing here reads as a promise. */
export function LandingRoadmap(): ReactElement {
  const { content } = useLandingContent();
  const { roadmap } = content;

  return (
    <Section id="roadmap">
      <SectionHeading {...roadmap.heading} />

      <div className="mt-12 grid gap-x-12 gap-y-10 lg:grid-cols-2">
        {STATUSES.map(status => {
          const items = roadmap.items.filter(item => item.status === status);
          return (
            <div key={status}>
              <RuleLabel meta={<Ltr>{items.length}</Ltr>}>
                <span className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={
                      status === 'building'
                        ? 'size-2 rounded-full bg-hc-accent-line'
                        : 'size-2 rounded-full inset-ring inset-ring-hc-line-emphasis'
                    }
                  />
                  {roadmap.statusLabels[status]}
                </span>
              </RuleLabel>
              <ul className="mt-2">
                {items.map(item => (
                  <li key={item.title} className="border-b border-hc-line-subtle py-4">
                    <h3 className="hc-heading text-hc-fg">{item.title}</h3>
                    <p className="hc-voice-body mt-1 text-hc-fg-2">{item.description}</p>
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
        className="hc-control hc-focus mt-8 inline-flex items-center gap-1 rounded-hc-sm text-hc-fg underline decoration-hc-accent-edge decoration-2 underline-offset-4"
      >
        {roadmap.follow}
        <ArrowUpRight className="size-4 rtl:-scale-x-100" aria-hidden="true" />
      </a>
    </Section>
  );
}
