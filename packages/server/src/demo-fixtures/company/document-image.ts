import type { DemoLocale } from './helpers.js';

/**
 * The picture of a demo document: a plain invoice drawn as SVG from the document's own figures,
 * carried in the row as a `data:` URL. Nothing is hosted anywhere, so the preview works wherever
 * the data is loaded, and what it shows always matches the row next to it.
 */

export interface DocumentImageInput {
  locale: DemoLocale;
  /** What the document is called on its face, e.g. "Tax invoice". */
  title: string;
  serialNumber: string;
  date: string;
  issuer: { name: string; details: string[] };
  recipient: { name: string; details: string[] };
  line: string;
  currency: string;
  net: number;
  /** Null for a document that carries no VAT line (a receipt, a foreign invoice). */
  vat: number | null;
  total: number;
  allocationNumber?: string | null;
}

const LABELS = {
  en: {
    to: 'Bill to',
    date: 'Date',
    description: 'Description',
    amount: 'Amount',
    subtotal: 'Subtotal',
    vat: 'VAT',
    total: 'Total',
    allocation: 'Allocation number',
    note: 'Demo document. The figures are invented.',
  },
  he: {
    to: 'לכבוד',
    date: 'תאריך',
    description: 'תיאור',
    amount: 'סכום',
    subtotal: 'סכום ביניים',
    vat: 'מע״מ',
    total: 'סה״כ לתשלום',
    allocation: 'מספר הקצאה',
    note: 'מסמך הדגמה. המספרים בדויים.',
  },
} as const;

const SYMBOLS: Record<string, string> = { ILS: '₪', USD: '$', EUR: '€', GBP: '£' };

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function money(amount: number, currency: string): string {
  const figure = amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${SYMBOLS[currency] ?? `${currency} `}${figure}`;
}

function displayDate(date: string): string {
  const [year, month, day] = date.split('-');
  return `${day}/${month}/${year}`;
}

export function documentImageSvg(input: DocumentImageInput): string {
  const labels = LABELS[input.locale];
  const rtl = input.locale === 'he';
  // The page is laid out once, left to right, and mirrored for Hebrew: `start` is the side a line
  // of text begins at, `end` the side figures are set against.
  const start = rtl ? 552 : 48;
  const end = rtl ? 48 : 552;
  const startAnchor = rtl ? 'end' : 'start';
  const endAnchor = rtl ? 'start' : 'end';
  const direction = rtl ? 'rtl' : 'ltr';

  const line = (
    y: number,
    value: string,
    options: { x?: number; anchor?: string; size?: number; weight?: number; fill?: string } = {},
  ): string =>
    `<text x="${options.x ?? start}" y="${y}" text-anchor="${options.anchor ?? startAnchor}" font-size="${options.size ?? 13}" font-weight="${options.weight ?? 400}" fill="${options.fill ?? '#1f1e1b'}">${escapeXml(value)}</text>`;
  const figure = (y: number, value: string, weight = 400, size = 13): string =>
    `<text x="${end}" y="${y}" text-anchor="${endAnchor}" direction="ltr" font-size="${size}" font-weight="${weight}" fill="#1f1e1b">${escapeXml(value)}</text>`;
  const rule = (y: number, colour = '#d9d6cc'): string =>
    `<line x1="48" x2="552" y1="${y}" y2="${y}" stroke="${colour}" stroke-width="1"/>`;

  const parts: string[] = [
    line(72, input.issuer.name, { size: 21, weight: 600 }),
    ...input.issuer.details.map((detail, index) =>
      line(94 + index * 17, detail, { size: 11.5, fill: '#6e6c65' }),
    ),
    rule(150, '#1f1e1b'),
    line(190, `${input.title} ${input.serialNumber}`, { size: 18, weight: 600 }),
    figure(190, `${labels.date}: ${displayDate(input.date)}`),
    line(238, labels.to, { size: 11, fill: '#6e6c65' }),
    line(259, input.recipient.name, { size: 14, weight: 600 }),
    ...input.recipient.details.map((detail, index) =>
      line(277 + index * 17, detail, { size: 11.5, fill: '#6e6c65' }),
    ),
    line(352, labels.description, { size: 11, fill: '#6e6c65' }),
    figure(352, labels.amount, 400, 11),
    rule(364),
    line(392, input.line),
    figure(392, money(input.net, input.currency)),
    rule(414),
  ];

  let y = 452;
  if (input.vat != null) {
    parts.push(
      line(y, labels.subtotal, { fill: '#6e6c65' }),
      figure(y, money(input.net, input.currency)),
    );
    y += 24;
    const rate = input.net ? Math.round((input.vat / input.net) * 100) : 0;
    parts.push(
      line(y, `${labels.vat} ${rate}%`, { fill: '#6e6c65' }),
      figure(y, money(input.vat, input.currency)),
    );
    y += 16;
    parts.push(rule(y));
    y += 28;
  }
  parts.push(
    line(y, labels.total, { size: 15, weight: 600 }),
    figure(y, money(input.total, input.currency), 600, 15),
  );
  if (input.allocationNumber) {
    parts.push(
      line(y + 44, `${labels.allocation}: ${input.allocationNumber}`, {
        size: 11.5,
        fill: '#6e6c65',
      }),
    );
  }
  parts.push(rule(736), line(760, labels.note, { size: 11, fill: '#6e6c65' }));

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800" width="600" height="800" direction="${direction}" font-family="Helvetica, Arial, sans-serif"><rect width="600" height="800" fill="#ffffff"/>${parts.join('')}</svg>`;
}

/** The picture as a URL a browser shows as it is, and the server's `URL` scalar accepts. */
export function documentImageUrl(input: DocumentImageInput): string {
  return `data:image/svg+xml;base64,${Buffer.from(documentImageSvg(input), 'utf8').toString('base64')}`;
}
