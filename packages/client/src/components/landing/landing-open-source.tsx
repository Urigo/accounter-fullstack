import type { ReactElement } from 'react';
import {
  BrandIcon,
  CLAUDE_MARK,
  GITHUB_MARK,
  GRAPHQL_MARK,
  MCP_MARK,
  OPENAI_MARK,
  OPENAPI_MARK,
  type BrandMark,
} from './landing-brand-icons.js';
import { GITHUB_URL, NPM_PACKAGES } from './landing-content.js';
import { useLandingContent } from './landing-i18n.js';
import { Ltr, SplitSection } from './landing-ui.js';

const ROW_MARKS: Record<'api' | 'agents', BrandMark[]> = {
  api: [GRAPHQL_MARK, OPENAPI_MARK],
  agents: [MCP_MARK, CLAUDE_MARK, OPENAI_MARK],
};

export function LandingOpenSource(): ReactElement {
  const { content } = useLandingContent();
  const { openSource } = content;

  return (
    <SplitSection id="open-source" heading={openSource.heading}>
      <ul className="border-b border-hc-line">
        {openSource.items.map(item => (
          <li key={item.id} className="border-t border-hc-line py-5">
            <h3 className="font-hc-serif text-xl text-hc-fg">{item.title}</h3>
            <p className="hc-voice-body mt-1 text-hc-fg-2">{item.description}</p>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-hc-fg-3">
              {item.id === 'repo' ? (
                <a
                  href={GITHUB_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="hc-focus hc-code flex items-center gap-2 rounded-hc-sm transition-colors hover:text-hc-fg"
                >
                  <BrandIcon mark={GITHUB_MARK} className="size-5 fill-current" />
                  <Ltr>Urigo/accounter-fullstack</Ltr>
                </a>
              ) : item.id === 'packages' ? (
                NPM_PACKAGES.map(name => (
                  <Ltr key={name} className="hc-code-small">
                    {name.replace('@accounter/', '')}
                  </Ltr>
                ))
              ) : (
                ROW_MARKS[item.id].map(mark => (
                  <BrandIcon key={mark.title} mark={mark} className="size-5 fill-current" />
                ))
              )}
            </div>
          </li>
        ))}
      </ul>
    </SplitSection>
  );
}
