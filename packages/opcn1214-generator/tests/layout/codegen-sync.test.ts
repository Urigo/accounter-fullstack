import { readFileSync } from 'node:fs';
import { renderCodesModule, renderLayoutModule } from '../../scripts/layout/render.js';
import {
  latestLayoutYear,
  layoutModuleUrl,
  layoutYears,
  readLayoutSources,
} from '../../scripts/layout/sources.js';

describe('generated layout modules', () => {
  it('finds the layout data of every supported year', () => {
    expect(layoutYears()).toEqual([2024, 2025]);
  });

  it.each(layoutYears())(
    'src/layout/%i/layout.generated.ts is in sync with its CSVs',
    async year => {
      const rendered = await renderLayoutModule(year, readLayoutSources(year));
      expect(rendered).toBe(readFileSync(layoutModuleUrl(year), 'utf8'));
    },
    30_000,
  );

  it('src/model/codes.generated.ts is in sync with the newest layout', async () => {
    const year = latestLayoutYear();
    expect(year).toBe(2025);
    const rendered = await renderCodesModule(year, readLayoutSources(year));
    expect(rendered).toBe(
      readFileSync(new URL('../../src/model/codes.generated.ts', import.meta.url), 'utf8'),
    );
  }, 30_000);
});
