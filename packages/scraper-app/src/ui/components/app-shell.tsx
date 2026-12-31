import type { ReactElement, ReactNode } from 'react';
import { Building2, History, Landmark, Play, Settings, type LucideIcon } from 'lucide-react';
import type { VaultChangeItem } from '../../shared/types.js';
import { useVaultChanges } from '../contexts/vault-context.js';
import { hasSectionChanges } from '../lib/change-labels.js';
import { screenHref, type Screen } from '../lib/screens.js';
import { cn, ThemeToggle } from './accounter.js';
import { Dot, type Tone } from './honeycomb.js';
import { VaultMenu } from './vault-menu.js';

const NAV: {
  screen: Screen;
  label: string;
  icon: LucideIcon;
  /** The parts of the vault its screen edits. */
  sections: VaultChangeItem['section'][];
}[] = [
  { screen: 'run', label: 'Run', icon: Play, sections: [] },
  { screen: 'sources', label: 'Sources', icon: Landmark, sections: ['sources', 'accounts'] },
  { screen: 'businesses', label: 'Businesses', icon: Building2, sections: ['businesses'] },
  { screen: 'history', label: 'History', icon: History, sections: [] },
  { screen: 'settings', label: 'Settings', icon: Settings, sections: ['settings'] },
];

/** Accounter's logo and this app's name, as in the web client's header. */
export function Brand(): ReactElement {
  return (
    <span className="flex items-center gap-3">
      <img src="/icons/accounter-logo.svg" alt="" className="size-[25px] dark:invert" />
      <span className="text-xl font-semibold max-sm:sr-only">Accounter</span>
      <span aria-hidden="true" className="text-xl text-hc-fg-3 max-sm:hidden">
        |
      </span>
      <span className="text-xl text-hc-fg-2">Scraper</span>
    </span>
  );
}

/** What a run asks for attention with, beside the Run screen's name. */
export type RunSignal = { tone: Tone; label: string } | null;

/** The frame of an open vault: the header, the screens' names, and the screen itself. */
export function AppShell({
  screen,
  runSignal,
  children,
}: {
  screen: Screen;
  runSignal: RunSignal;
  children: ReactNode;
}): ReactElement {
  const changes = useVaultChanges();
  return (
    <div className="min-h-screen bg-hc-canvas text-hc-fg">
      <header className="sticky top-0 z-20 border-b border-hc-line bg-hc-canvas/95 backdrop-blur-sm">
        <div className="flex h-14 items-center justify-between gap-4 px-4">
          <a href={screenHref('run')} className="hc-focus rounded-hc-sm">
            <Brand />
          </a>
          <div className="flex min-w-0 items-center gap-2">
            <VaultMenu />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-[80rem] max-md:flex-col">
        <nav
          aria-label="Screens"
          className="shrink-0 max-md:overflow-x-auto max-md:border-b max-md:border-hc-line md:sticky md:top-14 md:h-[calc(100vh-3.5rem)] md:w-52 md:border-e md:border-hc-line"
        >
          <ul className="flex p-2 md:flex-col md:gap-1 md:px-3 md:py-5">
            {NAV.map(({ screen: name, label, icon: Icon, sections }) => {
              const current = name === screen;
              const changed = sections.some(section => hasSectionChanges(changes, section));
              const signal = name === 'run' ? runSignal : null;
              return (
                <li key={name}>
                  <a
                    href={screenHref(name)}
                    aria-current={current ? 'page' : undefined}
                    className={cn(
                      'hc-focus hc-control flex h-9 items-center gap-1.5 rounded-hc-md px-2 whitespace-nowrap md:gap-2.5 md:px-3',
                      current
                        ? 'bg-hc-selected text-hc-fg'
                        : 'text-hc-fg-2 hover:bg-hc-hover hover:text-hc-fg',
                    )}
                  >
                    <Icon className="size-4 shrink-0 max-md:hidden" aria-hidden="true" />
                    {label}
                    {(signal || changed) && (
                      <span className="flex items-center md:ms-auto">
                        {signal && <Dot tone={signal.tone} label={signal.label} pulse />}
                        {changed && <Dot tone="warning" label="has unsaved changes" />}
                      </span>
                    )}
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>
        <main className="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8">{children}</main>
      </div>
    </div>
  );
}
