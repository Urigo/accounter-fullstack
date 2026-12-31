/** A calendar date, `YYYY-MM-DD`. Years 2000–2099 only: the file writes dates as `YYMMDD`. */
export type IsoDate = string;

/** A calendar month, `YYYY-MM`. */
export type YearMonth = string;

/** The paying institution, as registered with MASAV. */
export interface MasavInstitution {
  /**
   * Institution / subject code ("מוסד/נושא"), exactly 8 digits. Assigned by MASAV to every paying
   * institution and payment subject.
   */
  institutionCode: string;
  /** Sending institution code ("מוסד שולח"), exactly 5 digits. Assigned by MASAV. */
  senderCode: string;
  /** Institution name, printed on the header record. At most 30 characters. */
  name: string;
}

/** One credit transfer to one beneficiary. */
export interface MasavPayment {
  /**
   * Beneficiary name. Hebrew letters, printable ASCII, and spaces. Longer than 16 characters is cut
   * to the first 16 (the field width).
   */
  beneficiaryName: string;
  /** Beneficiary ID number (ת.ז. or company number), up to 9 digits, with a valid check digit. */
  beneficiaryId: string;
  /** Bank code, as listed by the Bank of Israel clearing house, 1–2 digits (e.g. `12`). */
  bankCode: string;
  /** Branch number, 1–3 digits. */
  branchCode: string;
  /** Account number, 1–9 digits, without the bank or branch. */
  accountNumber: string;
  /** Amount in agorot (1 ₪ = 100 agorot). A positive integer of at most 13 digits. */
  amountAgorot: number;
  /**
   * The sender's identifier for the beneficiary ("אסמכתא"), such as an employee number. Up to 20
   * digits. Written right-aligned with leading zeros; zeros when absent.
   */
  reference?: string;
  /** First month of the period the payment is for. Give both `periodFrom` and `periodTo`, or neither. */
  periodFrom?: YearMonth;
  /** Last month of the period the payment is for. */
  periodTo?: YearMonth;
}

/**
 * How names are written in the file. The spec does not say, and each bank reads its own; see "Text
 * fields" in the README.
 *
 * - `CP862`: Hebrew DOS, in visual order.
 * - `MASAV_7BIT`: the old 7-bit code, in which Hebrew letters are the bytes of `&` and `A`–`Z`, in
 *   visual order.
 * - `WINDOWS_1255`: Hebrew Windows, in reading order.
 * - `UTF_8`: in reading order. A Hebrew letter is two bytes, so a record with one is longer than 128
 *   bytes.
 */
export type MasavTextEncoding = 'CP862' | 'MASAV_7BIT' | 'WINDOWS_1255' | 'UTF_8';

export interface MasavCreditFileInput {
  institution: MasavInstitution;
  /** The value date of the transfers ("תאריך התשלום"). */
  paymentDate: IsoDate;
  /** The date the file is created ("תאריך יצירת הסרט"). Must not be after `paymentDate`. */
  creationDate: IsoDate;
  /** Serial number of the file, 1–999. Defaults to 1, the value the spec lists. */
  serialNumber?: number;
  /** How names are written. Defaults to `CP862`. Numbers do not depend on it. */
  textEncoding?: MasavTextEncoding;
  /** The transfers. At least one. */
  payments: readonly MasavPayment[];
}

/** A problem found in the input, with the path of the offending value. */
export interface MasavIssue {
  path: string;
  message: string;
}

export interface MasavCreditFile {
  /** The file to upload, in the chosen text encoding, every record followed by CR LF. */
  bytes: Uint8Array;
  /**
   * The same records as Unicode strings, 128 characters each, without line endings. Hebrew is in
   * the order the file stores it in.
   */
  records: string[];
  /** Number of movement records. */
  paymentCount: number;
  /** Sum of every payment, in agorot. */
  totalAgorot: number;
  /**
   * Things that are valid but worth a second look before uploading, such as two payments to the
   * same account.
   */
  warnings: MasavIssue[];
}
