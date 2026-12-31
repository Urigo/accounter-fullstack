import xlsx from 'node-xlsx';
import { buildXlsx, type XlsxSheet } from '../report-xlsx.helper.js';

/** A sheet as records keyed by its heading row, so a test names columns and not positions */
export type SheetRecords = Record<string, unknown>[];

function toRecords(data: unknown[][]): SheetRecords {
  const [headings, ...rows] = data;
  return rows.map(row =>
    Object.fromEntries(headings.map((heading, index) => [String(heading), row[index] ?? null])),
  );
}

/** The sheets of a workbook file, by name */
export function readWorkbook(file: Buffer): Record<string, SheetRecords> {
  return Object.fromEntries(
    xlsx.parse(file, { raw: true, defval: null }).map(sheet => [sheet.name, toRecords(sheet.data)]),
  );
}

/** Writes the sheets to a file and reads it back, so a test sees what Excel would */
export async function writeAndRead(sheets: XlsxSheet[]): Promise<Record<string, SheetRecords>> {
  return readWorkbook(await buildXlsx(sheets));
}
