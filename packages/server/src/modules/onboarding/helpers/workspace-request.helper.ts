import { GraphQLError } from 'graphql';

/**
 * Longest value of each text a workspace request stores, in characters (code points) after
 * trimming. The table's CHECK constraints (`2026-12-24T12-00-00.workspace-requests`) repeat them.
 */
export const WORKSPACE_REQUEST_MAX_LENGTH = {
  companyName: 200,
  companyNumber: 40,
  banks: 1000,
  accountant: 300,
  note: 2000,
  declineReason: 1000,
} as const;

type TextField = keyof typeof WORKSPACE_REQUEST_MAX_LENGTH;

export type WorkspaceRequestStatus = 'PENDING' | 'APPROVED' | 'DECLINED';

/** A workspace request as the API returns it, to its requester and to a super-admin alike. */
export type WorkspaceRequestRecord = {
  id: string;
  email: string;
  companyName: string;
  companyNumber: string;
  banks: string;
  accountant: string | null;
  note: string | null;
  status: WorkspaceRequestStatus;
  declineReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  decidedAt: Date | null;
  businessId: string | null;
};

/** The columns of a `workspace_requests` row that the API returns. */
export type WorkspaceRequestRow = {
  id: string;
  email: string;
  company_name: string;
  company_number: string;
  banks: string;
  accountant: string | null;
  note: string | null;
  status: string;
  decline_reason: string | null;
  created_at: Date;
  updated_at: Date;
  decided_at: Date | null;
  business_id: string | null;
};

export function toWorkspaceRequest(row: WorkspaceRequestRow): WorkspaceRequestRecord {
  return {
    id: row.id,
    email: row.email,
    companyName: row.company_name,
    companyNumber: row.company_number,
    banks: row.banks,
    accountant: row.accountant,
    note: row.note,
    // The column's CHECK allows nothing else.
    status: row.status as WorkspaceRequestStatus,
    declineReason: row.decline_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    decidedAt: row.decided_at,
    businessId: row.business_id,
  };
}

/** What `requestWorkspace` takes: the company's details, never who is asking. */
export type WorkspaceRequestDetailsInput = {
  companyName: string;
  companyNumber: string;
  banks: string;
  accountant?: string | null;
  note?: string | null;
};

/** The same, trimmed, with blank optional texts as null. */
export type WorkspaceRequestDetails = {
  companyName: string;
  companyNumber: string;
  banks: string;
  accountant: string | null;
  note: string | null;
};

function badInput(field: TextField, message: string): GraphQLError {
  return new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT', field } });
}

/** Characters as Postgres counts them for the CHECKs: code points, not UTF-16 code units. */
function tooLong(field: TextField, text: string): boolean {
  return Array.from(text).length > WORKSPACE_REQUEST_MAX_LENGTH[field];
}

/**
 * Trims the texts of a workspace request and checks them: the company's name, its number and its
 * banks are required, and every text has a longest length. A violation is a `BAD_USER_INPUT` error
 * that names the field.
 */
export function validateWorkspaceRequestInput(
  input: WorkspaceRequestDetailsInput,
): WorkspaceRequestDetails {
  const companyName = input.companyName.trim();
  if (!companyName) {
    throw badInput('companyName', 'A company name is required to request a workspace');
  }
  if (tooLong('companyName', companyName)) {
    throw badInput(
      'companyName',
      `The company name is too long: keep it to ${WORKSPACE_REQUEST_MAX_LENGTH.companyName} characters`,
    );
  }

  const companyNumber = input.companyNumber.trim();
  if (!companyNumber) {
    throw badInput('companyNumber', 'A company number is required to request a workspace');
  }
  if (tooLong('companyNumber', companyNumber)) {
    throw badInput(
      'companyNumber',
      `The company number is too long: keep it to ${WORKSPACE_REQUEST_MAX_LENGTH.companyNumber} characters`,
    );
  }

  const banks = input.banks.trim();
  if (!banks) {
    throw badInput('banks', 'Say which banks and cards the company uses to request a workspace');
  }
  if (tooLong('banks', banks)) {
    throw badInput(
      'banks',
      `The list of banks and cards is too long: keep it to ${WORKSPACE_REQUEST_MAX_LENGTH.banks} characters`,
    );
  }

  const accountant = input.accountant?.trim() || null;
  if (accountant && tooLong('accountant', accountant)) {
    throw badInput(
      'accountant',
      `The accountant's details are too long: keep them to ${WORKSPACE_REQUEST_MAX_LENGTH.accountant} characters`,
    );
  }

  const note = input.note?.trim() || null;
  if (note && tooLong('note', note)) {
    throw badInput(
      'note',
      `The note is too long: keep it to ${WORKSPACE_REQUEST_MAX_LENGTH.note} characters`,
    );
  }

  return { companyName, companyNumber, banks, accountant, note };
}

/** The reason of a decline: trimmed, null when blank, refused when too long. */
export function validateDeclineReason(reason: string | null | undefined): string | null {
  const text = reason?.trim() || null;
  if (text && tooLong('declineReason', text)) {
    throw badInput(
      'declineReason',
      `The reason is too long: keep it to ${WORKSPACE_REQUEST_MAX_LENGTH.declineReason} characters`,
    );
  }
  return text;
}

/** A request with no verified sign-in behind it. */
export function workspaceRequestUnauthenticatedError(): GraphQLError {
  return new GraphQLError('Sign in to request a workspace', {
    extensions: { code: 'UNAUTHENTICATED' },
  });
}

/**
 * The caller's email is not verified. An approval invites the requester's address, and an
 * invitation is only ever matched to a verified one, so an unverified address could never accept
 * what it asked for. It would also let anyone file a request in the name of an address they do
 * not own.
 */
export function workspaceRequestEmailNotVerifiedError(): GraphQLError {
  return new GraphQLError(
    'Your email address is not verified yet, so a workspace cannot be requested for it. Open the verification link that was sent to it, reload the page, then send the request again.',
    { extensions: { code: 'EMAIL_NOT_VERIFIED' } },
  );
}

/** The request is not open: it was approved or declined already, or the id is not a request. */
export function workspaceRequestNotOpenError(): GraphQLError {
  return new GraphQLError(
    'This workspace request is not open: it was already approved or declined, or it does not exist. Reload the list of requests.',
    { extensions: { code: 'BAD_USER_INPUT' } },
  );
}

/** A tenant created for a request must invite the address that asked. */
export function workspaceRequestOwnerMismatchError(requesterEmail: string): GraphQLError {
  return new GraphQLError(
    `A tenant created for this workspace request must invite its requester, ${requesterEmail}. Use that address as the owner email, or create the tenant without the request.`,
    { extensions: { code: 'BAD_USER_INPUT', requesterEmail } },
  );
}
