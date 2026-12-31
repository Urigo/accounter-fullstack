import { useEffect, useState } from 'react';

type Charts = typeof import('./charts.js');
let loaded: Charts | undefined;

/**
 * The page's charts, or undefined until their code is in. The figures do not wait for the chart
 * library, which is most of the page's code; the route loader starts it together with the page.
 *
 * Not `lazy` in a `<Suspense>`: React shows what was suspended no sooner than 300 ms after its
 * fallback, and the library is often in before that.
 */
export function useCharts(): Charts | undefined {
  const [charts, setCharts] = useState(loaded);
  useEffect(() => {
    if (charts) {
      return;
    }
    import('./charts.js').then(
      module => {
        loaded = module;
        setCharts(module);
      },
      // To the route's error screen, as for any code that did not load.
      error =>
        setCharts(() => {
          throw error;
        }),
    );
  }, [charts]);
  return charts;
}
