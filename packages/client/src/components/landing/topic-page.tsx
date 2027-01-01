import type { ReactElement } from 'react';
import { useLocation } from 'react-router';
import { LANDING_ACCESS_ANCHOR } from './landing-anchors.js';
import { FaqList } from './landing-faq.js';
import { LandingLangProvider, useLandingContent } from './landing-i18n.js';
import { LandingScreen } from './landing-screen.js';
import {
  LANDING_PATHS,
  publicPageOfPath,
  publicPath,
  TOPIC_IDS,
  TOPIC_SEO,
  type TopicId,
} from './landing-seo.js';
import { ButtonLink, Section, SectionHeading, SplitSection } from './landing-ui.js';
import { PublicDocument, usePageScroll } from './public-document.js';
import { TOPIC_CONTENT, TOPIC_PAGE_TEXT, type TopicSection } from './topic-content.js';

const LINK_CLASS =
  'hc-focus rounded-hc-xs text-hc-fg underline decoration-hc-accent-edge decoration-2 underline-offset-4';

/**
 * A page about one tax filing: what it is, who files it and what Accounter does for it. The answer
 * comes before the product, for a reader who arrived from a search with a question.
 *
 * Like the landing page it is static, and one component for every address (`PUBLIC_PAGES`). Unlike
 * it, somebody signed in can read it too.
 */
export function TopicPage(): ReactElement {
  const page = publicPageOfPath(useLocation().pathname);
  usePageScroll();
  const topic = page?.topic ?? TOPIC_IDS[0];

  return (
    <LandingLangProvider lang={page?.lang ?? 'he'} topic={topic}>
      <PublicDocument>
        <TopicArticle topic={topic} />
      </PublicDocument>
    </LandingLangProvider>
  );
}

function TopicArticle({ topic }: { topic: TopicId }): ReactElement {
  const { lang } = useLandingContent();
  const text = TOPIC_PAGE_TEXT[lang];
  const { heading, intro, facts, sections, product, faq, sources } = TOPIC_CONTENT[lang][topic];

  return (
    <>
      <Section>
        <a href={LANDING_PATHS[lang]} className="hc-body-dense hc-focus rounded-hc-xs text-hc-fg-2">
          Accounter
        </a>
        <h1 className="mt-4 max-w-3xl font-hc-serif text-4xl leading-tight font-normal text-balance text-hc-fg sm:text-5xl rtl:font-medium">
          {heading}
        </h1>
        <p className="mt-6 max-w-2xl font-hc-serif text-xl text-pretty text-hc-fg-2">{intro}</p>
        <dl className="mt-12 grid gap-x-10 border-t border-hc-line sm:grid-cols-2">
          {facts.map(fact => (
            <div key={fact.label} className="border-b border-hc-line py-4">
              <dt className="hc-body-dense text-hc-fg-3">{fact.label}</dt>
              <dd className="hc-voice-body mt-1 text-hc-fg">{fact.value}</dd>
            </div>
          ))}
        </dl>
        <p className="hc-body-dense mt-5 text-hc-fg-3">{text.checked}</p>
      </Section>

      {sections.map(section => (
        <SplitSection key={section.title} heading={{ title: section.title }} tone="surface">
          <TopicProse section={section} />
        </SplitSection>
      ))}

      <Section id="accounter">
        <p className="hc-body-dense mb-3 text-hc-fg-3">{text.productLabel}</p>
        <SectionHeading title={product.title} />
        <ul className="mt-8 grid max-w-5xl gap-x-10 gap-y-5 sm:grid-cols-2">
          {product.points.map(point => (
            <li key={point} className="hc-voice-body border-t border-hc-line pt-4 text-hc-fg">
              {point}
            </li>
          ))}
        </ul>
        <p className="hc-voice-body mt-8 max-w-2xl text-hc-fg-2">{product.limits}</p>
        {product.screen ? <LandingScreen name={product.screen} className="mt-12" /> : null}
      </Section>

      <SplitSection id="faq" heading={{ title: text.questionsTitle }}>
        <FaqList entries={faq} />
      </SplitSection>

      <Section tone="surface">
        <SectionHeading {...text.access} />
        <ButtonLink
          href={`${LANDING_PATHS[lang]}#${LANDING_ACCESS_ANCHOR}`}
          size="lg"
          className="mt-8"
        >
          {text.access.action}
        </ButtonLink>

        <div className="hc-voice-body mt-16 grid gap-10 border-t border-hc-line pt-10 sm:grid-cols-2">
          <nav aria-labelledby="more-topics">
            <h2 id="more-topics" className="hc-heading">
              {text.moreTitle}
            </h2>
            <ul className="mt-3 space-y-2">
              {TOPIC_IDS.filter(id => id !== topic).map(id => (
                <li key={id}>
                  <a href={publicPath({ lang, topic: id })} className={LINK_CLASS}>
                    {TOPIC_SEO[lang][id].label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <div>
            <h2 className="hc-heading">{text.sourcesTitle}</h2>
            <ul className="mt-3 space-y-2">
              {sources.map(source => (
                <li key={source.url}>
                  <a href={source.url} target="_blank" rel="noreferrer" className={LINK_CLASS}>
                    {source.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <p className="hc-body-dense mt-10 text-hc-fg-3">{text.disclaimer}</p>
      </Section>
    </>
  );
}

function TopicProse({ section }: { section: TopicSection }): ReactElement {
  const { paragraphs, table } = section;
  return (
    <>
      <div className="hc-voice-body max-w-2xl space-y-4 text-hc-fg">
        {paragraphs.map(paragraph => (
          <p key={paragraph}>{paragraph}</p>
        ))}
      </div>
      {table ? (
        <table className="mt-8 w-full max-w-2xl text-start">
          <thead>
            <tr className="border-b border-hc-line">
              <th scope="col" className="hc-overline w-24 py-2 text-start text-hc-fg-3">
                {table.columns.code}
              </th>
              <th scope="col" className="hc-overline py-2 text-start text-hc-fg-3">
                {table.columns.what}
              </th>
            </tr>
          </thead>
          <tbody>
            {table.rows.map(row => (
              <tr key={row.code} className="border-b border-hc-line-subtle">
                <th scope="row" className="py-2.5 text-start font-hc-mono text-sm font-normal">
                  {row.code}
                </th>
                <td className="hc-voice-body py-2.5 text-hc-fg-2">{row.what}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </>
  );
}
