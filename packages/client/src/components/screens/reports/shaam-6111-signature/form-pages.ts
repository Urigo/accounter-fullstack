import {
  BALANCE_SHEET_LAYOUT,
  isFormHeading,
  isFormTotal,
  PROFIT_AND_LOSS_LAYOUT,
  TAX_ADJUSTMENT_LAYOUT,
  type FormBlock,
  type FormLine,
} from '../shaam-6111-report/form-layout.js';

/** The section of the file a line is in */
export type FilePart = 'profitAndLoss' | 'taxAdjustment' | 'balanceSheet';

export type FormPage = {
  part: FilePart;
  /** The part's title, on the page it starts on */
  title?: { letter: string; text: string };
  blocks: readonly FormBlock[];
  /** `lines`: date, names and signatures of the taxpayer and the preparer; else one signature */
  signature: 'single' | 'lines';
};

/** The last line of each page of the paper form, per part: the pages break after these codes */
const PAGE_ENDS: Record<FilePart, readonly number[]> = {
  profitAndLoss: [1300, 3080, 5000],
  taxAdjustment: [],
  balanceSheet: [7600, 8000, 8888, 9000],
};

/** The pages where the taxpayer and the preparer sign by name; on the others there is one line */
const SIGNED_BY_NAME = new Set([4, 5, 10]);

/** Splits a part into the paper form's pages. A section may continue on the next page */
function pagesOf(layout: readonly FormBlock[], ends: readonly number[]): FormBlock[][] {
  const pages: FormBlock[][] = [[]];
  const add = (block: FormBlock) => pages.at(-1)!.push(block);
  const endAfter = (line: FormLine | undefined) => {
    if (line && ends.includes(line.code)) {
      pages.push([]);
    }
  };
  for (const block of layout) {
    if (isFormHeading(block)) {
      add(block);
      continue;
    }
    if (isFormTotal(block)) {
      add(block);
      endAfter(block.total);
      continue;
    }
    const split = block.lines.findIndex(line => ends.includes(line.code));
    if (split === -1) {
      add(block);
    } else {
      add({ title: block.title, lines: block.lines.slice(0, split + 1) });
      pages.push([]);
      add({ ...block, title: `${block.title} (המשך)`, lines: block.lines.slice(split + 1) });
    }
    endAfter(block.sum);
  }
  return pages;
}

/** The ten pages of the official form, in order */
export const FORM_6111_PAGES: readonly FormPage[] = (
  [
    ['profitAndLoss', 'א', 'נתוני רווח והפסד', PROFIT_AND_LOSS_LAYOUT],
    ['taxAdjustment', 'ב', 'נתוני דוח התאמה למס', TAX_ADJUSTMENT_LAYOUT],
    ['balanceSheet', 'ג', 'נתוני המאזן', BALANCE_SHEET_LAYOUT],
  ] as const
)
  .flatMap(([part, letter, text, layout]) =>
    pagesOf(layout, PAGE_ENDS[part]).map((blocks, index) => ({
      part,
      title: index === 0 ? { letter, text } : undefined,
      blocks,
    })),
  )
  .map((page, index) => ({
    ...page,
    signature: SIGNED_BY_NAME.has(index + 1) ? 'lines' : 'single',
  }));
