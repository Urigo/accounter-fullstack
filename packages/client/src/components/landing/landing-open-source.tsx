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
import { LandingIntro, LandingSection, Ltr } from './landing-ui.js';

const ROW_MARKS: Record<'api' | 'agents', BrandMark[]> = {
  api: [GRAPHQL_MARK, OPENAPI_MARK],
  agents: [MCP_MARK, CLAUDE_MARK, OPENAI_MARK],
};

/** The one dark band on the page: the code and the licence are the product's provenance. */
export function LandingOpenSource(): ReactElement {
  const { content } = useLandingContent();
  const { openSource } = content;

  return (
    <LandingSection id="open-source" tone="ink">
      <LandingIntro heading={openSource.heading} />

      <ul className="mt-10 grid gap-x-10 gap-y-10 md:grid-cols-2 lg:mt-14 lg:grid-cols-4">
        {openSource.items.map(item => (
          <li key={item.id} className="flex flex-col border-t border-[var(--pub-line)] pt-5">
            <h3 className="text-lg font-semibold tracking-[-0.02em] text-[var(--pub-fg)]">
              {item.title}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[var(--pub-fg-2)]">
              {item.description}
            </p>

            <div className="mt-5">
              {item.id === 'repo' ? (
                <a
                  href={GITHUB_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="pub-link pub-mono inline-flex items-center gap-2 text-xs"
                >
                  <BrandIcon mark={GITHUB_MARK} className="size-4 fill-current" />
                  <Ltr>Urigo/accounter-fullstack</Ltr>
                </a>
              ) : item.id === 'packages' ? (
                <ul className="flex flex-col gap-1">
                  {NPM_PACKAGES.map(name => (
                    <li key={name}>
                      <Ltr className="pub-mono text-xs text-[var(--pub-fg-2)]">
                        {name.replace('@accounter/', '')}
                      </Ltr>
                    </li>
                  ))}
                </ul>
              ) : (
                <ul className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  {ROW_MARKS[item.id].map(mark => (
                    <li
                      key={mark.title}
                      className="inline-flex items-center gap-1.5 text-xs text-[var(--pub-fg-2)]"
                    >
                      <BrandIcon mark={mark} className="size-3.5 fill-current" />
                      {mark.title}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </li>
        ))}
      </ul>
    </LandingSection>
  );
}
