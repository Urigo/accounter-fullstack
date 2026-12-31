import { useEffect, type ReactElement, type ReactNode } from 'react';
import { ThemeProvider as NextThemesProvider } from 'next-themes';

/**
 * Paper is light. Tax forms and reports are printed from the app, so the dark class comes off the
 * document for the length of a print and goes back after it. So does the `color-scheme` that
 * next-themes writes on the document beside the class: with it left dark, the browser paints the
 * margins of every printed page black.
 */
function usePrintInLight(): void {
  useEffect(() => {
    const root = document.documentElement;
    let wasDark = false;
    let colorScheme = '';
    function beforePrint(): void {
      wasDark = root.classList.contains('dark');
      root.classList.remove('dark');
      if (wasDark) {
        colorScheme = root.style.colorScheme;
        root.style.colorScheme = 'light';
      }
    }
    function afterPrint(): void {
      if (wasDark) {
        root.classList.add('dark');
        root.style.colorScheme = colorScheme;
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
