/** What an example receipt says. */
export type ExampleReceipt = {
  merchant: string;
  date: string;
  line: string;
  amount: number;
  currency: string;
  /** VAT that is part of the amount; left out on a receipt from abroad. */
  vat?: number;
};

const FOOTER = 'Example receipt. Everything on it is made up.';

/** Text of a PDF's standard fonts: Latin letters only, so a longer dash becomes a hyphen. */
function pdfText(value: string): string {
  return value
    .replaceAll('–', '-')
    .replaceAll(/[^\u0020-\u007E]/g, '?')
    .replaceAll(/[\\()]/g, character => `\\${character}`);
}

/**
 * A receipt as a one-page PDF, written out by hand: an example needs a file to attach, and a few
 * lines of text in a font every reader has are not worth a library.
 */
export function receiptPdf({
  merchant,
  date,
  line,
  amount,
  currency,
  vat,
}: ExampleReceipt): Uint8Array<ArrayBuffer> {
  const money = (value: number) =>
    `${currency} ${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const text = (x: number, y: number, value: string, { bold = false, size = 11 } = {}) =>
    `BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x} ${y} Td (${pdfText(value)}) Tj ET`;
  const content = [
    text(40, 380, merchant, { bold: true, size: 18 }),
    text(40, 356, `Receipt, ${date.split('-').reverse().join('/')}`),
    '40 340 m 380 340 l S',
    text(40, 316, line),
    ...(vat == null ? [] : [text(40, 280, 'Before VAT'), text(290, 280, money(amount - vat))]),
    ...(vat == null ? [] : [text(40, 262, 'VAT'), text(290, 262, money(vat))]),
    text(40, 236, 'Total', { bold: true, size: 13 }),
    text(290, 236, money(amount), { bold: true, size: 13 }),
    text(40, 40, FOOTER, { size: 9 }),
  ].join('\n');

  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 440] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
  ];
  let file = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = file.length;
    file += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const start = file.length;
  file += [
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`,
    ...offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`),
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`,
  ].join('');
  // every character is one byte: `pdfText` lets nothing else through
  return new Uint8Array(Buffer.from(file, 'latin1'));
}
