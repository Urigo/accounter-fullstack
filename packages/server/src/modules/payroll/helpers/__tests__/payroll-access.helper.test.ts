import { describe, expect, it } from 'vitest';
import {
  assertCanDownloadForm,
  assertCanManagePayroll,
  assertCanReadPayroll,
  assertCanReadWorker,
  assertCanReviewPayroll,
  assertCanSubmitOwnInputs,
  assertRunTransition,
  canAttachPayroll,
  type PayrollCaller,
} from '../payroll-access.helper.js';

const BUSINESS = '00000000-0000-4000-8000-0000000000aa';
const OTHER_BUSINESS = '00000000-0000-4000-8000-0000000000bb';
const OWNER_USER = '00000000-0000-4000-8000-000000000101';
const ACCOUNTANT_USER = '00000000-0000-4000-8000-000000000102';
const EMPLOYEE_USER = '00000000-0000-4000-8000-000000000103';
const OTHER_EMPLOYEE_USER = '00000000-0000-4000-8000-000000000104';

const owner: PayrollCaller = { userId: OWNER_USER, roleId: 'business_owner', businessId: BUSINESS };
const accountant: PayrollCaller = {
  userId: ACCOUNTANT_USER,
  roleId: 'accountant',
  businessId: BUSINESS,
};
const employee: PayrollCaller = { userId: EMPLOYEE_USER, roleId: 'employee', businessId: BUSINESS };
const apiKey: PayrollCaller = { userId: null, roleId: 'employee', businessId: BUSINESS };
const viewer: PayrollCaller = {
  userId: '00000000-0000-4000-8000-000000000105',
  roleId: 'demo_viewer',
  businessId: BUSINESS,
};

const ownWorker = {
  business_id: '00000000-0000-4000-8000-000000000201',
  owner_id: BUSINESS,
  user_id: EMPLOYEE_USER,
};
const colleague = {
  business_id: '00000000-0000-4000-8000-000000000202',
  owner_id: BUSINESS,
  user_id: OTHER_EMPLOYEE_USER,
};
const foreignWorker = { ...ownWorker, owner_id: OTHER_BUSINESS };

const code = (fn: () => void) => {
  try {
    fn();
    return null;
  } catch (error) {
    return (error as { extensions?: { code?: string } }).extensions?.code ?? 'UNKNOWN';
  }
};

describe('payroll roles', () => {
  it('lets only the owner change payroll', () => {
    expect(code(() => assertCanManagePayroll(owner))).toBeNull();
    expect(code(() => assertCanManagePayroll(accountant))).toBe('FORBIDDEN');
    expect(code(() => assertCanManagePayroll(employee))).toBe('FORBIDDEN');
  });

  it('lets the owner and the accountant review payroll, not an employee', () => {
    expect(code(() => assertCanReviewPayroll(owner))).toBeNull();
    expect(code(() => assertCanReviewPayroll(accountant))).toBeNull();
    expect(code(() => assertCanReviewPayroll(employee))).toBe('FORBIDDEN');
  });

  it('lets the owner and the accountant, in person, attach a payroll to its salary charge', () => {
    for (const person of [owner, accountant]) {
      expect(canAttachPayroll(person)).toBe(true);
      expect(canAttachPayroll({ ...person, isAgent: true })).toBe(false);
      expect(canAttachPayroll({ ...person, readOnly: true })).toBe(false);
    }
    expect(canAttachPayroll(employee)).toBe(false);
  });
});

describe('assertCanReadWorker', () => {
  it('lets reviewers read every worker of their business', () => {
    expect(code(() => assertCanReadWorker(owner, colleague))).toBeNull();
    expect(code(() => assertCanReadWorker(accountant, ownWorker))).toBeNull();
  });

  it('lets an employee read only their own record', () => {
    expect(code(() => assertCanReadWorker(employee, ownWorker))).toBeNull();
    expect(code(() => assertCanReadWorker(employee, colleague))).toBe('FORBIDDEN');
  });

  it('refuses a worker of another business, to anyone', () => {
    expect(code(() => assertCanReadWorker(owner, foreignWorker))).toBe('FORBIDDEN');
    expect(code(() => assertCanReadWorker(employee, foreignWorker))).toBe('FORBIDDEN');
  });

  it('refuses a caller without a user (an API key)', () => {
    expect(code(() => assertCanReadWorker(apiKey, { ...ownWorker, user_id: null }))).toBe(
      'FORBIDDEN',
    );
  });
});

describe('assertCanSubmitOwnInputs', () => {
  it('accepts the employee entering their own days for an open month', () => {
    expect(
      code(() => assertCanSubmitOwnInputs({ caller: employee, worker: ownWorker, runStatus: null })),
    ).toBeNull();
    expect(
      code(() =>
        assertCanSubmitOwnInputs({ caller: employee, worker: ownWorker, runStatus: 'IN_REVIEW' }),
      ),
    ).toBeNull();
  });

  it("refuses someone else's record and a user without a record", () => {
    expect(
      code(() => assertCanSubmitOwnInputs({ caller: employee, worker: colleague, runStatus: null })),
    ).toBe('FORBIDDEN');
    expect(
      code(() => assertCanSubmitOwnInputs({ caller: employee, worker: null, runStatus: null })),
    ).toBe('FORBIDDEN');
  });

  it('refuses a finalized month', () => {
    expect(
      code(() =>
        assertCanSubmitOwnInputs({ caller: employee, worker: ownWorker, runStatus: 'FINALIZED' }),
      ),
    ).toBe('PAYROLL_MONTH_FINALIZED');
  });
});

describe('assertCanDownloadForm', () => {
  it('keeps employer forms to reviewers', () => {
    expect(code(() => assertCanDownloadForm({ caller: accountant, form: 'FORM_102', worker: null }))).toBeNull();
    expect(code(() => assertCanDownloadForm({ caller: employee, form: 'FORM_126', worker: null }))).toBe(
      'FORBIDDEN',
    );
  });

  it("lets an employee download their own payslip and 106, not a colleague's", () => {
    expect(
      code(() => assertCanDownloadForm({ caller: employee, form: 'PAYSLIP', worker: ownWorker })),
    ).toBeNull();
    expect(
      code(() => assertCanDownloadForm({ caller: employee, form: 'FORM_106', worker: ownWorker })),
    ).toBeNull();
    expect(
      code(() => assertCanDownloadForm({ caller: employee, form: 'PAYSLIP', worker: colleague })),
    ).toBe('FORBIDDEN');
  });

  it('refuses a reviewer the forms of a worker of another business', () => {
    expect(
      code(() => assertCanDownloadForm({ caller: owner, form: 'PAYSLIP', worker: foreignWorker })),
    ).toBe('FORBIDDEN');
  });
});

describe('assertRunTransition', () => {
  it('follows draft → review → approved → finalized', () => {
    expect(code(() => assertRunTransition({ caller: owner, from: 'DRAFT', to: 'IN_REVIEW' }))).toBeNull();
    expect(
      code(() => assertRunTransition({ caller: accountant, from: 'IN_REVIEW', to: 'APPROVED' })),
    ).toBeNull();
    expect(
      code(() => assertRunTransition({ caller: owner, from: 'APPROVED', to: 'FINALIZED' })),
    ).toBeNull();
  });

  it('lets only the owner finalize, and only an approved run', () => {
    expect(
      code(() => assertRunTransition({ caller: accountant, from: 'APPROVED', to: 'FINALIZED' })),
    ).toBe('FORBIDDEN');
    expect(code(() => assertRunTransition({ caller: owner, from: 'DRAFT', to: 'FINALIZED' }))).toBe(
      'PAYROLL_RUN_INVALID_STATUS',
    );
  });

  it('refuses an employee and any move out of finalized', () => {
    expect(code(() => assertRunTransition({ caller: employee, from: 'DRAFT', to: 'APPROVED' }))).toBe(
      'FORBIDDEN',
    );
    expect(
      code(() => assertRunTransition({ caller: owner, from: 'FINALIZED', to: 'IN_REVIEW' })),
    ).toBe('PAYROLL_MONTH_FINALIZED');
  });
});

describe('a read-only member', () => {
  it('reads payroll as the accountant does', () => {
    expect(code(() => assertCanReadPayroll(owner))).toBeNull();
    expect(code(() => assertCanReadPayroll(accountant))).toBeNull();
    expect(code(() => assertCanReadPayroll(viewer))).toBeNull();
    expect(code(() => assertCanReadPayroll(employee))).toBe('FORBIDDEN');

    expect(code(() => assertCanReadWorker(viewer, ownWorker))).toBeNull();
    expect(code(() => assertCanReadWorker(viewer, colleague))).toBeNull();
    // Another business's worker stays out of reach, as for everyone.
    expect(code(() => assertCanReadWorker(viewer, foreignWorker))).toBe('FORBIDDEN');

    expect(
      code(() => assertCanDownloadForm({ caller: viewer, form: 'FORM_102', worker: null })),
    ).toBeNull();
    expect(
      code(() => assertCanDownloadForm({ caller: viewer, form: 'PAYSLIP', worker: colleague })),
    ).toBeNull();
    expect(
      code(() => assertCanDownloadForm({ caller: viewer, form: 'PAYSLIP', worker: foreignWorker })),
    ).toBe('FORBIDDEN');
  });

  it('does not review, manage or submit', () => {
    // These gate writes: approving a run, commenting on it, attaching a run to a charge.
    expect(code(() => assertCanReviewPayroll(viewer))).toBe('FORBIDDEN');
    expect(code(() => assertCanManagePayroll(viewer))).toBe('FORBIDDEN');
    expect(
      code(() => assertRunTransition({ caller: viewer, from: 'IN_REVIEW', to: 'APPROVED' })),
    ).toBe('FORBIDDEN');
    expect(code(() => assertRunTransition({ caller: viewer, from: 'DRAFT', to: 'IN_REVIEW' }))).toBe(
      'FORBIDDEN',
    );
    expect(
      code(() => assertCanSubmitOwnInputs({ caller: viewer, worker: ownWorker, runStatus: null })),
    ).toBe('FORBIDDEN');
  });
});
