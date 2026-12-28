import type { ReactElement } from 'react';
import { Check } from 'lucide-react';
import { CopyButton } from '../public/primitives.js';
import { AgentTerminal } from '../public/product-visuals.js';
import { MCP_URL } from './landing-content.js';
import { useLandingContent } from './landing-i18n.js';
import { LandingIntro, LandingSection, Ltr } from './landing-ui.js';

/**
 * The agent API: four tools, the limits the server sets, the MCP address, and one example
 * conversation. Product-native documentation, not a fake terminal.
 */
export function LandingAgents(): ReactElement {
  const { content } = useLandingContent();
  const { agents } = content;

  return (
    <LandingSection id="agents" tone="paper">
      <LandingIntro heading={agents.heading} />

      <div className="mt-10 grid gap-12 lg:mt-14 lg:grid-cols-12 lg:gap-14">
        <div className="flex min-w-0 flex-col gap-10 lg:col-span-5">
          <div>
            <h3 className="pub-h3 text-[var(--pub-fg)]">{agents.toolsTitle}</h3>
            <dl className="mt-4 border-t border-[var(--pub-line)]">
              {agents.tools.map(tool => (
                <div key={tool.name} className="border-b border-[var(--pub-line)] py-4">
                  <dt className="pub-mono text-sm font-medium text-[var(--pub-fg)]">{tool.name}</dt>
                  <dd className="mt-1 text-sm leading-relaxed text-[var(--pub-fg-2)]">
                    {tool.description}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          <div>
            <h3 className="pub-h3 text-[var(--pub-fg)]">{agents.guardsTitle}</h3>
            <ul className="mt-4 grid gap-3">
              {agents.guards.map(guard => (
                <li
                  key={guard}
                  className="flex items-start gap-3 text-sm leading-relaxed text-[var(--pub-fg-2)]"
                >
                  <Check
                    className="mt-0.5 size-4 shrink-0 text-[var(--pub-accent-fg)]"
                    strokeWidth={2.5}
                    aria-hidden="true"
                  />
                  {guard}
                </li>
              ))}
            </ul>
          </div>

          <div className="border-t border-[var(--pub-line)] pt-5">
            <p className="text-sm leading-relaxed text-[var(--pub-fg-2)]">
              {agents.connectBefore}
              <Ltr className="pub-mono rounded-md border border-[var(--pub-line)] bg-[var(--pub-bg-2)] px-1.5 py-0.5 text-[13px] text-[var(--pub-fg)]">
                {MCP_URL.replace('https://', '')}
              </Ltr>
              {agents.connectAfter}
            </p>
            <div className="mt-4">
              <CopyButton value={MCP_URL} label={agents.copy} copiedLabel={agents.copied} />
            </div>
          </div>
        </div>

        <div className="min-w-0 lg:col-span-7">
          <AgentTerminal agents={agents} note={content.exampleNote} />
        </div>
      </div>
    </LandingSection>
  );
}
