import type { ReactElement, ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button, cn, ThemeToggle } from './accounter.js';
import { Brand } from './app-shell.js';

/** The page before a vault is open: the app's name, one thing to do, and a way back. */
export function OnboardingFrame({
  title,
  description,
  wide = false,
  back,
  children,
}: {
  title: string;
  description?: ReactNode;
  wide?: boolean;
  back?: { label: string; onClick: () => void; disabled?: boolean };
  children: ReactNode;
}): ReactElement {
  return (
    <div className="flex min-h-screen flex-col bg-hc-canvas text-hc-fg">
      <header className="flex h-14 items-center justify-between px-4">
        <Brand />
        <ThemeToggle />
      </header>
      <main
        className={cn(
          'mx-auto w-full flex-1 px-4 pt-[8vh] pb-16',
          wide ? 'max-w-[52rem]' : 'max-w-[28rem]',
        )}
      >
        {back && (
          <Button
            variant="ghost"
            size="sm"
            className="-ms-2.5 mb-4 text-hc-fg-2"
            disabled={back.disabled}
            onClick={back.onClick}
          >
            <ArrowLeft className="rtl:rotate-180" aria-hidden="true" />
            {back.label}
          </Button>
        )}
        <h1 className="hc-voice-display">{title}</h1>
        {description && <p className="mt-2 max-w-[38rem] text-sm text-hc-fg-2">{description}</p>}
        <div className="mt-8">{children}</div>
      </main>
    </div>
  );
}
