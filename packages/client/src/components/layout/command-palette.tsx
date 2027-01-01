import { lazy, Suspense, useEffect, useState, type ReactElement } from 'react';
import { Search } from 'lucide-react';
import { t } from '../../i18n/index.js';
import { Button } from '../ui/button.js';

// Loaded on first open: cmdk, the dialog and the businesses query stay out of the first bundle.
const CommandPaletteDialog = lazy(() =>
  import('./command-palette-dialog.js').then(m => ({ default: m.CommandPaletteDialog })),
);

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** ⌘K / Ctrl+K anywhere in the app, or the header button, opens the search palette. */
export function CommandPalette(): ReactElement {
  const [open, setOpen] = useState(false);
  // Mounted from the first open on, so closing keeps the loaded chunk and its query.
  const [mounted, setMounted] = useState(false);

  function show(): void {
    setMounted(true);
    setOpen(true);
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setMounted(true);
        setOpen(current => !current);
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="h-8 gap-2 px-2 font-normal text-muted-foreground"
        onClick={show}
        aria-label={t('Search')}
        data-slot="command-palette-trigger"
      >
        <Search className="size-4" />
        <span className="hidden 2xl:inline">{t('Search')}</span>
        <kbd dir="ltr" className="hidden rounded border bg-muted px-1 text-xs 2xl:inline">
          {isMac ? '⌘K' : 'Ctrl K'}
        </kbd>
      </Button>
      {mounted && (
        <Suspense fallback={null}>
          <CommandPaletteDialog open={open} onOpenChange={setOpen} />
        </Suspense>
      )}
    </>
  );
}
