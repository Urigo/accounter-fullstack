import type { CSSProperties, ReactElement } from 'react';
import { Check, FileCheck2 } from 'lucide-react';
import { cn } from '@/lib/utils.js';
import type { HowStage, LandingContent } from '../landing/landing-content.js';
import { FigureCaption, Ltr } from './primitives.js';
import { useInView } from './use-in-view.js';

function StageBody({ stage, content }: { stage: HowStage; content: LandingContent }): ReactElement {
  const { example, how, compliance, features } = content;

  if (stage.id === 'transactions') {
    return (
      <div className="overflow-hidden rounded-[16px] border border-[var(--pub-line)] bg-[var(--pub-bg)]">
        <div className="grid grid-cols-[auto_1fr_auto] items-baseline gap-6 border-b border-[var(--pub-line)] px-4 py-2.5 text-[13px] text-[var(--pub-fg-3)]">
          <span>{how.visuals.columns.date}</span>
          <span>{how.visuals.columns.details}</span>
          <span className="text-end">{how.visuals.columns.amount}</span>
        </div>
        <div className="grid grid-cols-[auto_1fr_auto] items-baseline gap-6 px-4 py-4">
          <span className="pub-mono text-xs whitespace-nowrap text-[var(--pub-fg-2)]">
            <Ltr>{example.date}</Ltr>
          </span>
          <span className="min-w-0 text-sm text-[var(--pub-fg)]">{example.transaction.source}</span>
          <Ltr className="pub-mono text-sm text-[var(--pub-fg)]">{example.transaction.amount}</Ltr>
        </div>
        <div className="border-t border-[var(--pub-line)] px-4 py-3 text-[13px] text-[var(--pub-fg-3)]">
          {stage.caption.replaceAll(' · ', ', ')}
        </div>
      </div>
    );
  }

  if (stage.id === 'documents') {
    return (
      <div className="grid gap-4">
        <div className="rounded-[16px] border border-[var(--pub-line)] bg-[var(--pub-bg)] p-5">
          <div className="flex items-baseline justify-between gap-4">
            <span className="text-[13px] text-[var(--pub-fg-3)]">{example.document.label}</span>
            <span className="pub-mono text-xs text-[var(--pub-fg-3)]">
              <Ltr>{example.date}</Ltr>
            </span>
          </div>
          <p className="mt-3 text-xl font-semibold tracking-[-0.02em] text-[var(--pub-fg)]">
            {example.counterparty}
          </p>
          <div className="mt-5 flex items-end justify-between gap-4 border-t border-[var(--pub-line)] pt-4">
            <span className="text-sm text-[var(--pub-fg-2)]">{how.visuals.extracted}</span>
            <Ltr className="pub-mono text-xl font-medium text-[var(--pub-fg)]">
              {example.document.amount}
            </Ltr>
          </div>
        </div>
        <p className="text-sm text-[var(--pub-fg-2)]">{example.document.source}</p>
      </div>
    );
  }

  if (stage.id === 'ledger') {
    return (
      <div className="grid gap-4">
        <div className="overflow-hidden rounded-[16px] border border-[var(--pub-line)] bg-[var(--pub-bg)]">
          <div className="grid grid-cols-[3rem_1fr_auto] gap-4 border-b border-[var(--pub-line)] px-4 py-2.5 text-[13px] text-[var(--pub-fg-3)]">
            <span aria-hidden="true" />
            <span>{example.ledger.label}</span>
            <span className="text-end">{how.visuals.columns.amount}</span>
          </div>
          {example.ledger.rows.map(row => (
            <div
              key={row.account}
              className="grid grid-cols-[3rem_1fr_auto] items-baseline gap-4 border-b border-[var(--pub-line)] px-4 py-3.5 last:border-b-0"
            >
              <span className="text-[13px] text-[var(--pub-fg-3)]">{example.ledger[row.side]}</span>
              <span className="min-w-0 text-sm text-[var(--pub-fg)]">{row.account}</span>
              <Ltr className="pub-mono text-sm text-[var(--pub-fg)]">{row.amount}</Ltr>
            </div>
          ))}
        </div>
        <p className="flex items-center gap-2 text-sm text-[var(--pub-fg-2)]">
          <Check className="size-4 text-[var(--pub-accent-fg)]" aria-hidden="true" />
          {how.visuals.balanced}
        </p>
      </div>
    );
  }

  if (stage.id === 'tax') {
    const uniformCode = compliance.rows[1]?.code ?? 'קובץ אחיד';
    const codes = ['PCN874', '6111', '1214', uniformCode];
    return (
      <ul className="overflow-hidden rounded-[16px] border border-[var(--pub-line)] bg-[var(--pub-bg)]">
        {codes.map(code => (
          <li
            key={code}
            className="flex items-center justify-between gap-4 border-b border-[var(--pub-line)] px-4 py-3.5 last:border-b-0"
          >
            <span className="flex min-w-0 items-center gap-3">
              <FileCheck2
                className="size-4 shrink-0 text-[var(--pub-accent-fg)]"
                aria-hidden="true"
              />
              <span className="pub-mono truncate text-sm text-[var(--pub-fg)]">
                <Ltr>{code}</Ltr>
              </span>
            </span>
            <span className="shrink-0 text-[13px] font-medium text-[var(--pub-accent-fg)]">
              {compliance.ready}
            </span>
          </li>
        ))}
      </ul>
    );
  }

  const reportNames = stage.caption.split('·').map(part => part.trim());
  const bars = [44, 58, 50, 72, 64, 88, 76, 96];
  return (
    <div className="rounded-[16px] border border-[var(--pub-line)] bg-[var(--pub-bg)] p-5">
      <div className="pub-bars flex h-32 items-end gap-2.5" aria-hidden="true">
        {bars.map((height, index) => (
          <span
            key={index}
            className="flex-1 rounded-t-[4px] bg-[var(--pub-accent)]"
            style={
              {
                height: `${height}%`,
                opacity: 0.35 + index * 0.08,
                '--i': index,
              } as CSSProperties
            }
          />
        ))}
      </div>
      <div className="mt-5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-[var(--pub-line)] pt-4">
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-[var(--pub-fg-2)]">
          {reportNames.map(name => (
            <li key={name}>{name}</li>
          ))}
        </ul>
        <span className="text-[13px] font-medium text-[var(--pub-accent-fg)]">
          {features.visuals.savedSnapshot}
        </span>
      </div>
    </div>
  );
}

/** One stage of the pipeline, shown as a plain product specimen. Invented figures, captioned. */
export function StageVisuals({
  stage,
  content,
  className,
}: {
  stage: HowStage;
  content: LandingContent;
  className?: string;
}): ReactElement {
  return (
    <figure className={className}>
      <div className="min-h-[280px] rounded-[28px] border border-[var(--pub-line)] bg-[var(--pub-bg-2)] p-5 sm:p-10">
        <p className="text-sm font-semibold text-[var(--pub-fg)]">{stage.label}</p>
        <div className="mt-5">
          <StageBody stage={stage} content={content} />
        </div>
      </div>
      <FigureCaption className="first-letter:uppercase">
        {stage.caption.replaceAll(' · ', ', ')}. {content.exampleNote}
      </FigureCaption>
    </figure>
  );
}

/** An invented payslip, to show what a payroll run produces. */
export function PayslipCard({
  slip,
  note,
  className,
}: {
  slip: LandingContent['payroll']['slip'];
  note: string;
  className?: string;
}): ReactElement {
  return (
    <figure className={className}>
      <div className="rounded-[24px] border border-[var(--pub-line)] bg-[var(--pub-bg)] p-6 shadow-[0_1px_2px_rgb(10_13_18/0.03),0_12px_32px_rgb(37_58_120/0.06)] sm:p-8">
        <div className="flex items-baseline justify-between gap-4">
          <h3 className="text-lg font-semibold tracking-[-0.02em] text-[var(--pub-fg)]">
            {slip.title}
          </h3>
          <span className="pub-mono text-xs text-[var(--pub-fg-3)]">
            <Ltr>{slip.period}</Ltr>
          </span>
        </div>

        <dl className="mt-5 border-t border-[var(--pub-line)]">
          {slip.rows.map(row => (
            <div
              key={row.label}
              className="flex items-baseline justify-between gap-4 border-b border-[var(--pub-line)] py-3"
            >
              <dt className="text-sm text-[var(--pub-fg-2)]">{row.label}</dt>
              <dd className="pub-mono text-sm text-[var(--pub-fg)]">
                <Ltr>{row.value}</Ltr>
              </dd>
            </div>
          ))}
          <div className="pt-5">
            <dt className="text-sm font-medium text-[var(--pub-fg-2)]">{slip.net.label}</dt>
            <dd className="pub-mono mt-1 text-[2.5rem] leading-none font-semibold tracking-[-0.03em] text-[var(--pub-fg)]">
              <Ltr>{slip.net.value}</Ltr>
            </dd>
          </div>
        </dl>
      </div>
      <FigureCaption>{note}</FigureCaption>
    </figure>
  );
}

/** The example agent conversation, set as editorial turns rather than a fake terminal window. */
export function AgentTerminal({
  agents,
  note,
  className,
}: {
  agents: LandingContent['agents'];
  note: string;
  className?: string;
}): ReactElement {
  const { ref, inView } = useInView<HTMLOListElement>();

  return (
    <figure className={className}>
      <div className="rounded-[24px] border border-[var(--pub-line)] bg-[var(--pub-bg)] p-5 shadow-[0_1px_2px_rgb(10_13_18/0.03),0_12px_32px_rgb(37_58_120/0.06)] sm:p-8">
        <p className="text-sm font-semibold text-[var(--pub-fg)]">{agents.transcriptTitle}</p>
        <ol ref={ref} className={cn('pub-turns mt-5 flex flex-col gap-5', inView && 'is-in')}>
          {agents.transcript.map((line, index) =>
            line.who === 'tool' ? (
              <li
                key={line.text}
                dir="ltr"
                style={{ '--i': index } as CSSProperties}
                className="pub-mono border-s-2 border-[var(--pub-accent)] bg-[var(--pub-bg-2)] px-4 py-2.5 text-[13px] leading-relaxed break-words whitespace-pre-wrap text-[var(--pub-fg-2)]"
              >
                <span className="text-[var(--pub-accent-fg)]">→ </span>
                {line.text}
              </li>
            ) : (
              <li key={line.text} style={{ '--i': index } as CSSProperties} className="grid gap-1">
                <span className="text-[13px] font-medium text-[var(--pub-fg-3)]">
                  {agents.speakers[line.who]}
                </span>
                <p className="text-base leading-relaxed text-[var(--pub-fg)]">{line.text}</p>
              </li>
            ),
          )}
        </ol>
      </div>
      <FigureCaption>{note}</FigureCaption>
    </figure>
  );
}

/** Brands Accounter reads from, set as a plain directory grouped by what they are. */
export function LogoWall({
  groups,
  className,
}: {
  groups: LandingContent['integrations']['groups'];
  className?: string;
}): ReactElement {
  return (
    <div className={cn('grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3', className)}>
      {groups.map(group => (
        <section key={group.title} className="border-t border-[var(--pub-line)] pt-4">
          <h3 className="text-base font-semibold text-[var(--pub-fg)]">{group.title}</h3>
          <ul className="mt-3 flex flex-col gap-1.5">
            {group.items.map(item => (
              <li key={item} className="text-sm text-[var(--pub-fg-2)]">
                {item}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
