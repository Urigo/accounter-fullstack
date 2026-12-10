import type { ReactElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  Blank,
  CheckBox,
  FilledBlank,
  FormBoxedSection,
  FormHeadCell,
  FormHeadRow,
  FormHeaderCell,
  FormNumberCell,
  FormRow,
  FormSection,
  FormSheet,
  FormSignatureRow,
  FormTable,
  FormTextCell,
  FormTitleBlock,
} from '../sheet.js';
import { byTestId, cleanup, render } from './render-helper.js';

afterEach(cleanup);

describe('FormSheet', () => {
  it('is an A4, right-to-left Hebrew page that prints as bare paper', async () => {
    const el = await render(
      <FormSheet testId="sheet" className="form-x">
        content
      </FormSheet>,
    );
    const sheet = byTestId(el, 'sheet');
    expect(sheet.tagName).toBe('ARTICLE');
    expect(sheet.getAttribute('dir')).toBe('rtl');
    expect(sheet.getAttribute('lang')).toBe('he');
    expect(sheet.getAttribute('data-compact')).toBe('false');
    expect(sheet.className).toContain('form-x');
    expect(sheet.className).toContain('max-w-[210mm]');
    expect(sheet.className).toContain('print:border-0');
    expect(sheet.className).toContain('print:shadow-none');
    expect(sheet.textContent).toBe('content');
  });

  it('lets the caller\'s classes win over the page\'s own', async () => {
    const el = await render(
      <FormSheet testId="sheet" className="max-w-none p-0">
        x
      </FormSheet>,
    );
    const { className } = byTestId(el, 'sheet');
    expect(className).toContain('max-w-none');
    expect(className).not.toContain('max-w-[210mm]');
    expect(className).toContain('p-0');
    expect(className).not.toContain('p-8');
  });

  it('starts a new printed page, with a gap on screen, only when asked', async () => {
    const el = await render(
      <>
        <FormSheet testId="first">1</FormSheet>
        <FormSheet testId="second" breakBefore>
          2
        </FormSheet>
      </>,
    );
    expect(byTestId(el, 'first').className).not.toContain('break-before-page');
    expect(byTestId(el, 'first').className).not.toContain('mt-6');
    const second = byTestId(el, 'second').className;
    expect(second).toContain('print:break-before-page');
    expect(second).toContain('mt-6');
    expect(second).toContain('print:mt-0');
  });

  it('marks a compact page', async () => {
    const el = await render(
      <FormSheet testId="sheet" compact>
        x
      </FormSheet>,
    );
    expect(byTestId(el, 'sheet').getAttribute('data-compact')).toBe('true');
  });
});

describe('title and sections', () => {
  it('prints the title and the subtitle, and tightens the title in a compact form', async () => {
    const el = await render(
      <>
        <FormTitleBlock title="הטופס" subtitle="לשנת המס 2024" compact />
        <FormTitleBlock title="בלי כותרת משנה" />
      </>,
    );
    const [first, second] = [...el.querySelectorAll('header')];
    expect(first.querySelector('h2')?.textContent).toBe('הטופס');
    expect(first.querySelector('p')?.textContent).toBe('לשנת המס 2024');
    expect(first.className).toContain('print:mb-1.5');
    expect(second.querySelector('p')).toBeNull();
    expect(second.className).not.toContain('print:mb-1.5');
  });

  it('keeps a section on one printed page, with an optional heading', async () => {
    const el = await render(
      <>
        <FormSection title="פרטים" compact>
          a
        </FormSection>
        <FormSection>b</FormSection>
      </>,
    );
    const [first, second] = [...el.querySelectorAll('section')];
    expect(first.className).toContain('break-inside-avoid');
    expect(first.className).toContain('print:mb-1.5');
    expect(first.querySelector('h3')?.textContent).toBe('פרטים');
    expect(second.querySelector('h3')).toBeNull();
  });

  it('boxes the declaration with a spaced heading, and lets the caller adjust the spacing', async () => {
    const el = await render(
      <FormBoxedSection title="הצהרה" className="mb-2">
        text
      </FormBoxedSection>,
    );
    const section = el.querySelector('section')!;
    expect(section.className).toContain('border-gray-900');
    expect(section.className).toContain('mb-2');
    // the caller's margin replaces the default one rather than stacking on it
    expect(section.className).not.toContain('mb-3');
    expect(section.querySelector('h3')?.textContent).toBe('הצהרה');
  });
});

describe('header cell, check box and blanks', () => {
  it('shows the label over the value', async () => {
    const el = await render(
      <FormHeaderCell label="שם" className="col-span-5">
        חברה
      </FormHeaderCell>,
    );
    const cell = el.firstElementChild!;
    expect(cell.className).toContain('col-span-5');
    expect(cell.textContent).toBe('שםחברה');
  });

  it('prints a ticked, an empty and an undecided box', async () => {
    const el = await render(
      <>
        <CheckBox checked />
        <CheckBox checked={false} />
        <CheckBox checked={null} />
      </>,
    );
    const boxes = [...el.querySelectorAll('[role="img"]')];
    expect(boxes.map(box => box.textContent)).toEqual(['☑', '☐', '☐']);
    expect(boxes.map(box => box.getAttribute('aria-label'))).toEqual([
      'מסומן',
      'לא מסומן',
      'לא מסומן',
    ]);
    // only the undecided one carries the on-screen marker, which never prints
    const marks = el.querySelectorAll('[data-testid="undecided-mark"]');
    expect(marks).toHaveLength(1);
    expect(marks[0].className).toContain('print:hidden');
  });

  it('draws an empty line to write on, and a filled one', async () => {
    const el = await render(
      <>
        <Blank className="w-full" />
        <FilledBlank className="min-w-24">2024</FilledBlank>
      </>,
    );
    const [blank, filled] = [...el.querySelectorAll('span')];
    expect(blank.className).toContain('border-b');
    expect(blank.className).toContain('w-full');
    expect(blank.textContent).toBe(' ');
    expect(filled.textContent).toBe('2024');
    expect(filled.className).toContain('min-w-24');
  });
});

describe('FormSignatureRow', () => {
  it('has a line and a caption for each field, and content above a line when given', async () => {
    const el = await render(
      <FormSignatureRow
        fields={[
          { label: 'תאריך' },
          { label: 'תפקיד', above: <b data-testid="role">choice</b> },
          { label: 'חתימה' },
        ]}
      />,
    );
    const row = el.firstElementChild!;
    expect(row.className).toContain('grid-cols-3');
    expect([...row.children].map(field => field.lastElementChild?.textContent)).toEqual([
      'תאריך',
      'תפקיד',
      'חתימה',
    ]);
    expect(row.querySelectorAll('span.border-b')).toHaveLength(3);
    expect(row.children).toHaveLength(3);
    expect(byTestId(el, 'role').parentElement?.children[1].tagName).toBe('SPAN');
  });
});

describe('table', () => {
  it('lays out the columns, the header and the rows', async () => {
    const el = await render(
      <FormTable
        columns={['w-8', undefined, 'w-1/4']}
        head={
          <FormHeadRow>
            <FormHeadCell>שוק</FormHeadCell>
            <FormHeadCell className="leading-tight">סכום</FormHeadCell>
            <th />
          </FormHeadRow>
        }
      >
        <FormRow testId="r1">
          <td>1</td>
          <FormTextCell>ארה״ב</FormTextCell>
          <FormNumberCell value={1234.4} />
        </FormRow>
        <FormRow testId="r2" compact>
          <td>2</td>
        </FormRow>
      </FormTable>,
    );
    const cols = [...el.querySelectorAll('col')];
    expect(cols.map(col => col.className)).toEqual(['w-8', '', 'w-1/4']);
    expect(el.querySelector('table')?.className).toContain('table-fixed');
    expect([...el.querySelectorAll('thead th')].map(th => th.textContent)).toEqual([
      'שוק',
      'סכום',
      '',
    ]);
    expect(byTestId(el, 'r1').className).toContain('h-[8.5mm]');
    expect(byTestId(el, 'r1').className).not.toContain('print:h-[6mm]');
    expect(byTestId(el, 'r2').className).toContain('print:h-[6mm]');
    expect(byTestId(el, 'r1').textContent).toBe('1ארה״ב1,234');
  });

  it('omits the header when there is none', async () => {
    const el = await render(
      <FormTable columns={[undefined]}>
        <FormRow>
          <td>x</td>
        </FormRow>
      </FormTable>,
    );
    expect(el.querySelector('thead')).toBeNull();
  });
});

describe('number and text cells', () => {
  const cellDiv = (el: HTMLElement) => el.querySelector('td > div') as HTMLElement;

  it('formats an amount in whole shekels, left to right', async () => {
    const el = await render(
      <table>
        <tbody>
          <tr>
            <FormNumberCell value={-1500.6} />
          </tr>
        </tbody>
      </table>,
    );
    expect(cellDiv(el).textContent).toBe('−1,501');
    expect(cellDiv(el).getAttribute('dir')).toBe('ltr');
    expect(cellDiv(el).className).toContain('tabular-nums');
  });

  it('formats a percent with two decimals', async () => {
    const el = await render(
      <table>
        <tbody>
          <tr>
            <FormNumberCell value={12.5} kind="percent" />
          </tr>
        </tbody>
      </table>,
    );
    expect(cellDiv(el).textContent).toBe('12.50%');
  });

  it('leaves an empty value empty, but keeps a total over its double line', async () => {
    const el = await render(
      <table>
        <tbody>
          <tr>
            <FormNumberCell value={null} />
            <FormNumberCell value={undefined} kind="percent" total />
            <FormNumberCell value={0} total />
          </tr>
        </tbody>
      </table>,
    );
    const [empty, emptyTotal, zeroTotal] = [...el.querySelectorAll('td > div')];
    expect(empty.textContent).toBe('');
    expect(empty.className).not.toContain('border-double');
    expect(emptyTotal.textContent).toBe(' ');
    expect(emptyTotal.className).toContain('border-double');
    expect(emptyTotal.className).toContain('font-bold');
    // zero is a value: it prints
    expect(zeroTotal.textContent).toBe('0');
  });

  it('centres text over a line', async () => {
    const el = await render(
      <table>
        <tbody>
          <tr>
            <FormTextCell>גרמניה</FormTextCell>
          </tr>
        </tbody>
      </table>,
    );
    expect(cellDiv(el).textContent).toBe('גרמניה');
    expect(cellDiv(el).className).toContain('text-center');
    expect(cellDiv(el).className).toContain('border-b');
  });
});

describe('cell options', () => {
  const inRow = (cell: ReactElement) => (
    <table>
      <tbody>
        <tr>{cell}</tr>
      </tbody>
    </table>
  );

  it('takes a test id, and an extra class on the text', async () => {
    const el = await render(
      inRow(
        <FormTextCell testId="text-cell" className="text-start">
          x
        </FormTextCell>,
      ),
    );
    expect(byTestId(el, 'text-cell').querySelector('div')?.className).toContain('text-start');
    cleanup();
    const number = await render(inRow(<FormNumberCell testId="number-cell" value={5} />));
    expect(byTestId(number, 'number-cell').textContent).toBe('5');
  });

  it('crosses out an empty number cell', async () => {
    const el = await render(inRow(<FormNumberCell testId="c" value={null} crossed />));
    const cell = byTestId(el, 'c');
    expect(cell.getAttribute('data-crossed')).toBe('true');
    expect(cell.textContent).toBe('');
    expect(cell.className).toContain('relative');
    const cross = cell.querySelector('svg')!;
    expect(cross.getAttribute('aria-hidden')).toBe('true');
    expect(cross.querySelectorAll('line')).toHaveLength(2);
  });

  it('never drops a value or a marker for the cross: a crossed cell that holds data shows it', async () => {
    const el = await render(
      inRow(<FormNumberCell testId="c" value={1234} crossed marker={<i>dot</i>} />),
    );
    const cell = byTestId(el, 'c');
    expect(cell.getAttribute('data-crossed')).toBe('true');
    expect(cell.textContent).toContain('1,234');
    expect(cell.textContent).toContain('dot');
    expect(cell.querySelector('svg')).not.toBeNull();
    cleanup();
    const text = await render(
      inRow(
        <FormTextCell testId="t" crossed marker={<i>dot</i>}>
          kept
        </FormTextCell>,
      ),
    );
    expect(byTestId(text, 't').textContent).toContain('kept');
    expect(byTestId(text, 't').textContent).toContain('dot');
    expect(byTestId(text, 't').querySelector('svg')).not.toBeNull();
  });

  it('crosses out an empty text cell and a total cell', async () => {
    const text = await render(inRow(<FormTextCell testId="t" crossed />));
    expect(byTestId(text, 't').textContent).toBe('');
    expect(byTestId(text, 't').querySelector('svg')).not.toBeNull();
    cleanup();
    const total = await render(inRow(<FormNumberCell testId="n" value={null} total crossed />));
    expect(byTestId(total, 'n').querySelector('svg')).not.toBeNull();
    expect(byTestId(total, 'n').textContent).toBe('');
  });

  it('takes a cell class and a tooltip on the cell itself', async () => {
    const el = await render(
      inRow(<FormNumberCell testId="n" value={1} cellClassName="bg-gray-100" title="why" />),
    );
    expect(byTestId(el, 'n').className).toContain('bg-gray-100');
    expect(byTestId(el, 'n').getAttribute('title')).toBe('why');
  });

  it('does not cross out a cell by default', async () => {
    const el = await render(inRow(<FormNumberCell testId="n" value={1} />));
    expect(byTestId(el, 'n').getAttribute('data-crossed')).toBeNull();
    expect(byTestId(el, 'n').querySelector('svg')).toBeNull();
  });

  it('shows a marker on screen only, beside the value', async () => {
    const el = await render(
      inRow(
        <>
          <FormNumberCell testId="n" value={1000} marker={<b data-testid="dot">dot</b>} />
          <FormTextCell testId="t" marker={<b data-testid="dot2">dot</b>}>
            x
          </FormTextCell>
        </>,
      ),
    );
    for (const id of ['dot', 'dot2']) {
      const dot = byTestId(el, id);
      expect(dot.parentElement?.className).toContain('print:hidden');
    }
    expect(byTestId(el, 'n').textContent).toBe('1,000dot');
  });

  it('formats the value with the given function instead of its kind', async () => {
    const el = await render(
      inRow(<FormNumberCell testId="n" value={12.345} format={value => `${value.toFixed(1)} bn`} />),
    );
    expect(byTestId(el, 'n').textContent).toBe('12.3 bn');
  });

  it('makes a cell with a marker a positioning context, so the marker can overlay it', async () => {
    const el = await render(
      inRow(
        <>
          <FormNumberCell testId="with" value={1} marker={<b>m</b>} />
          <FormNumberCell testId="without" value={1} />
        </>,
      ),
    );
    expect(byTestId(el, 'with').className).toContain('relative');
    expect(byTestId(el, 'without').className).not.toContain('relative');
  });
});