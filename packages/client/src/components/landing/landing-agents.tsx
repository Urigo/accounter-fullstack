import type { ReactElement } from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils.js';
import { MCP_URL } from './landing-content.js';
import { useLandingContent } from './landing-i18n.js';
import { Ltr, RuleLabel, Section, SectionHeading } from './landing-ui.js';

/**
 * The agent API. The one dark section on the page: it is where the product
 * stops being screens and becomes something another program talks to.
 */
export function LandingAgents(): ReactElement {
  const { content } = useLandingContent();
  const { agents } = content;

  return (
    <Section id="agents" tone="dark">
      <SectionHeading {...agents.heading} />

      <div className="mt-12 grid gap-12 lg:grid-cols-12">
        <div className="flex min-w-0 flex-col gap-10 lg:col-span-5">
          <div>
            <RuleLabel meta={<Ltr>{agents.tools.length}</Ltr>}>{agents.toolsTitle}</RuleLabel>
            <dl className="mt-2">
              {agents.tools.map(tool => (
                <div
                  key={tool.name}
                  className="flex items-baseline gap-4 border-b border-hc-line-subtle py-2.5"
                >
                  <dt className="w-20 shrink-0">
                    <Ltr className="hc-code text-hc-accent-fg">{tool.name}</Ltr>
                  </dt>
                  <dd className="hc-voice-body text-hc-fg-2">{tool.description}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div>
            <RuleLabel>{agents.guardsTitle}</RuleLabel>
            <ul className="mt-4 flex flex-col gap-3">
              {agents.guards.map(guard => (
                <li key={guard} className="hc-voice-body flex items-start gap-3 text-hc-fg-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-hc-accent-fg" aria-hidden="true" />
                  {guard}
                </li>
              ))}
            </ul>
          </div>

          <p className="hc-body-dense text-hc-fg-3">
            {agents.connectBefore}
            <Ltr className="hc-code rounded-hc-xs bg-hc-surface px-1.5 py-0.5 text-hc-fg">
              {MCP_URL.replace('https://', '')}
            </Ltr>
            {agents.connectAfter}
          </p>
        </div>

        <div className="min-w-0 lg:col-span-7">
          <Transcript />
        </div>
      </div>
    </Section>
  );
}

/** An invented exchange, and captioned as one. Tool calls are shown as the agent makes them. */
function Transcript(): ReactElement {
  const { content } = useLandingContent();
  const { agents } = content;

  return (
    <figure>
      <div className="rounded-hc-lg bg-hc-surface p-5 shadow-hc-panel">
        <RuleLabel>{agents.transcriptTitle}</RuleLabel>
        <ol className="mt-4 flex flex-col gap-3">
          {agents.transcript.map(line =>
            line.who === 'tool' ? (
              <li
                key={line.text}
                dir="ltr"
                className="hc-code overflow-x-auto rounded-hc-md bg-hc-inset px-3 py-2 whitespace-pre text-hc-fg-2 inset-ring inset-ring-hc-line-subtle"
              >
                <span className="text-hc-accent-fg">→ </span>
                {line.text}
              </li>
            ) : (
              <li key={line.text} className="flex gap-3">
                <span
                  className={cn(
                    'hc-overline w-14 shrink-0 pt-1',
                    line.who === 'you' ? 'text-hc-fg-3' : 'text-hc-accent-fg',
                  )}
                >
                  {agents.speakers[line.who]}
                </span>
                <span
                  className={cn(
                    'hc-voice-lede',
                    line.who === 'you' ? 'text-hc-fg' : 'text-hc-fg-2',
                  )}
                >
                  {line.text}
                </span>
              </li>
            ),
          )}
        </ol>
      </div>
      <figcaption className="hc-body-dense mt-3 text-hc-fg-3">{content.exampleNote}</figcaption>
    </figure>
  );
}
