import { useEffect, type ReactElement, type ReactNode } from 'react';
import { ThemeProvider as NextThemesProvider } from 'next-themes';

/**
 * Paper is light. Tax forms and reports are printed from the app, so the dark class comes off the
 * document for the length of a print and goes back after it.
 */
function usePrintInLight(): void {
  useEffect(() => {
    const root = document.documentElement;
    let wasDark = false;
    function beforePrint(): void {
      wasDark = root.classList.contains('dark');
      root.classList.remove('dark');
    }
    function afterPrint(): void {
      if (wasDark) {
        root.classList.add('dark');
      }
      wasDark = false;
    }
    window.addEventListener('beforeprint', beforePrint);
    window.addEventListener('afterprint', afterPrint);
    return (): void => {
      window.removeEventListener('beforeprint', beforePrint);
      window.removeEventListener('afterprint', afterPrint);
    };
  }, []);
}

/**
 * The theme is a `dark` class on the document, which the Honeycomb tokens and the mirrored colour
 * scales in `scales.css` follow. Light unless the user picks otherwise in the header.
 */
export function ThemeProvider({ children }: { children: ReactNode }): ReactElement {
  usePrintInLight();
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="light"
      enableSystem
      disableTransitionOnChange
      storageKey="accounter-theme"
    >
      {children}
    </NextThemesProvider>
  );
}
