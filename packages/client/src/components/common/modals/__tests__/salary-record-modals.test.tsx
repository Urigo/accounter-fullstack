import type { ReactElement } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserContext, type UserInfo } from '../../../../providers/user-context.js';
import { EditSalaryRecordModal } from '../edit-salary-record-modal.js';
import { InsertSalaryRecordModal } from '../insert-salary-record-modal.js';

const EMPLOYEE = { id: 'employee-1', name: 'Alpha Example' };
const EMPLOYER = { id: 'business-1', name: 'Example Ltd' };

const state = vi.hoisted(() => ({
  /** What the mutation hooks send to the server, once their own checks passed. */
  execute: vi.fn<(variables: unknown) => Promise<unknown>>(),
}));

/** A native select in place of the popover combo box, so a test can pick an option directly */
vi.mock('../../inputs/combo-box.js', () => ({
  ComboBox: ({
    name,
    data,
    value,
    onChange,
  }: {
    name: string;
    data: { value: string; label: string }[];
    value?: string | null;
    onChange: (value: string) => void;
  }): ReactElement => (
    <select aria-label={name} value={value ?? ''} onChange={event => onChange(event.target.value)}>
      <option value="" />
      {data.map(option => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}));
vi.mock('../../../../hooks/use-api-mutation.js', () => ({
  useApiMutation: () => ({ fetching: false, execute: state.execute }),
}));
vi.mock('../../../../hooks/use-get-employees.js', () => ({
  useGetEmployees: () => ({ employees: [EMPLOYEE], fetching: false }),
}));
vi.mock('../../../../hooks/use-get-businesses.js', () => ({
  useGetBusinesses: () => ({
    selectableBusinesses: [{ value: EMPLOYER.id, label: EMPLOYER.name }],
    fetching: false,
  }),
}));
vi.mock('../../../../hooks/use-get-funds.js', () => ({
  useGetFunds: () => ({ pensionFunds: [], trainingFunds: [], fetching: false }),
}));
vi.mock('../../../../relay/form-query.js', () => ({
  useFormQuery: () => ({
    data: {
      salaryRecordsByDates: [
        {
          month: '2026-05',
          charge: null,
          employee: EMPLOYEE,
          employer: EMPLOYER,
          directAmount: { raw: 4000 },
          baseAmount: { raw: 4440 },
          jobPercentage: 0,
          hours: 80,
          hourlyRate: { raw: 55.5 },
        },
      ],
    },
    fetching: false,
  }),
}));

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });

beforeEach(() => {
  vi.clearAllMocks();
  state.execute.mockResolvedValue({ month: '2026-05', employee: { id: EMPLOYEE.id } });
});

describe('InsertSalaryRecordModal', () => {
  const setInsertSalaryRecord = vi.fn();
  const add = () => fireEvent.click(screen.getByRole('button', { name: 'Add salary record' }));

  function open() {
    render(
      <MemoryRouter>
        <UserContext.Provider
          value={{
            userContext: { context: { adminBusinessId: EMPLOYER.id } } as UserInfo,
            setUserContext: vi.fn(),
          }}
        >
          <InsertSalaryRecordModal
            insertSalaryRecordParams={{ month: '2026-05' }}
            setInsertSalaryRecord={setInsertSalaryRecord}
          />
        </UserContext.Provider>
      </MemoryRouter>,
    );
    type('employeeId', EMPLOYEE.id);
  }

  it('adds a month with no pay, as a full-time job unless something else is typed', async () => {
    open();
    expect(field('Job %').value).toBe('100%');
    type('Direct Payment', '0');
    add();

    await waitFor(() => expect(setInsertSalaryRecord).toHaveBeenCalledExactlyOnceWith(undefined));
    expect(state.execute).toHaveBeenCalledExactlyOnceWith({
      salaryRecords: [
        {
          employeeId: EMPLOYEE.id,
          employer: EMPLOYER.id,
          month: '2026-05',
          directPaymentAmount: 0,
          jobPercentage: 100,
        },
      ],
    });
  });

  it('adds the month of a worker paid by the hour', async () => {
    open();
    type('Direct Payment', '4000');
    type('Job %', '0');
    type('Hours Worked', '80');
    type('Hourly Rate', '55.5');
    add();

    await waitFor(() => expect(state.execute).toHaveBeenCalledOnce());
    expect(state.execute.mock.lastCall?.[0]).toMatchObject({
      salaryRecords: [
        { directPaymentAmount: 4000, jobPercentage: 0, hours: 80, hourlyRate: 55.5 },
      ],
    });
  });

  it('says what is missing instead of adding a record without its pay', async () => {
    open();
    add();

    expect(await screen.findByText('Required')).toBeTruthy();
    expect(state.execute).not.toHaveBeenCalled();
  });
});

describe('EditSalaryRecordModal', () => {
  it('shows how the worker is employed, and sends only a corrected job percentage', async () => {
    const onDone = vi.fn();
    render(
      <MemoryRouter>
        <EditSalaryRecordModal
          recordVariables={{ employeeId: EMPLOYEE.id, month: '2026-05' }}
          onDone={onDone}
        />
      </MemoryRouter>,
    );
    expect(field('Job %').value).toBe('0%');
    expect(field('Hours Worked').value).toBe('80');
    expect(field('Hourly Rate').value).toBe('55.5');

    type('Job %', '45');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    expect(state.execute).toHaveBeenCalledExactlyOnceWith({
      salaryRecord: { employeeId: EMPLOYEE.id, month: '2026-05', jobPercentage: 45 },
    });
  });
});
