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
import { Ltr, Section, SectionHeading } from './landing-ui.js';

const CARD_MARKS: Record<'api' | 'agents', BrandMark[]> = {
  api: [GRAPHQL_MARK, OPENAPI_MARK],
  agents: [MCP_MARK, CLAUDE_MARK, OPENAI_MARK],
};

export function LandingOpenSource(): ReactElement {
  const { content } = useLandingContent();
  const { openSource } = content;

  return (
    <Section id="open-source">
      <SectionHeading {...openSource.heading} />

      <div className="mt-12 grid gap-4 sm:grid-cols-2">
        {openSource.cards.map(card => (
          <article
            key={card.id}
            className="flex flex-col rounded-hc-lg bg-hc-surface p-5 shadow-hc-card"
          >
            <h3 className="font-hc-serif text-2xl text-hc-fg">{card.title}</h3>
            <p className="hc-voice-body mt-2 grow text-hc-fg-2">{card.description}</p>
            <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-hc-line-subtle pt-4 text-hc-fg-3">
              {card.id === 'repo' ? (
                <a
                  href={GITHUB_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="hc-focus hc-code flex items-center gap-2 rounded-hc-sm transition-colors hover:text-hc-fg"
                >
                  <BrandIcon mark={GITHUB_MARK} className="size-5 fill-current" />
                  <Ltr>Urigo/accounter-fullstack</Ltr>
                </a>
              ) : card.id === 'packages' ? (
                NPM_PACKAGES.map(name => (
                  <Ltr key={name} className="hc-code-small">
                    {name.replace('@accounter/', '')}
                  </Ltr>
                ))
              ) : (
                CARD_MARKS[card.id].map(mark => (
                  <BrandIcon key={mark.title} mark={mark} className="size-5 fill-current" />
                ))
              )}
            </div>
          </article>
        ))}
      </div>
    </Section>
  );
}
