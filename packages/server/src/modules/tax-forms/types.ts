import type { Injector } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import type { TimelessDateString } from '../../shared/types/index.js';
import type { ReportOwnerAccess } from '../auth/helpers/report-owner.helper.js';
import type { TaxFormSignatory } from '../reports/helpers/tax-form-signature.helper.js';
import type { StoredTaxFormCells, TaxFormCellState } from './helpers/tax-form-cells.helper.js';

export type * from './__generated__/types.js';
export type * from './__generated__/tax-forms.types.js';

/** A form by the number it is stored under */
export type TaxFormNumber = '1214' | '6111';

/** Which form, whose and of which year */
export type TaxFormKey = { ownerId: string; form: TaxFormNumber; year: number };

/** The file for the tax authority, by the day it states and what it contains */
export type TaxFormFileStamp = { date: TimelessDateString; hash: string };

/** A form as it was last saved */
export type TaxFormDraftRow = {
  cells: StoredTaxFormCells;
  /** Null when the form had errors, and so no file */
  file: TaxFormFileStamp | null;
  savedAt: Date;
};

/** A final copy, without the two documents: they are read only when asked for */
export type TaxFormFinalRow = {
  id: string;
  ownerId: string;
  year: number;
  model: unknown;
  fileName: string;
  file: TaxFormFileStamp;
  formName: string;
  formPages: number;
  finalizedAt: Date;
  reason: string | null;
};

/** The file for the tax authority as it is generated now */
export type TaxFormFile = { bytes: Uint8Array; fileName: string; stamp: TaxFormFileStamp };

/** The official form filled in from a file, checked against it */
export type FilledTaxForm = {
  fileName: string;
  pdf: Uint8Array;
  pages: number;
  template: { year: number; hash: string };
};

/** A form as it is computed at one moment, for saving or finalizing */
export type TaxFormSnapshot = {
  cells: readonly TaxFormCellState[];
  /** How many errors the form has */
  errorCount: number;
  /** How many warnings leave the file incomplete: a draft may have them, a final copy may not */
  incompleteCount: number;
  /** The file, and all the data of the form as JSON takes it; null while the form has errors */
  final: { file: TaxFormFile; model: () => Promise<unknown> } | null;
};

/** What a form tells the drafts and the final copies about itself */
export type TaxFormAdapter = {
  form: TaxFormNumber;
  assertYear: (year: number) => void;
  resolveOwner: (
    injector: Injector,
    requestedOwnerId: string | null | undefined,
    access: ReportOwnerAccess,
  ) => Promise<string>;
  /** Changes whenever a typed value of the year is saved; read on `client` inside a transaction */
  typedState: (
    injector: Injector,
    ownerId: string,
    year: number,
    client?: PoolClient,
  ) => Promise<string>;
  /** `earlierFile` is of the draft or the reviewed one: a form that did not change since gives it again */
  snapshot: (
    injector: Injector,
    of: { ownerId: string; year: number; earlierFile: TaxFormFileStamp | null },
  ) => Promise<TaxFormSnapshot>;
  /** Refuses a form that does not show what the file says */
  fillOfficialForm: (params: {
    file: TaxFormFile;
    year: number;
    signatories: readonly TaxFormSignatory[];
    at: Date;
  }) => Promise<FilledTaxForm>;
};
