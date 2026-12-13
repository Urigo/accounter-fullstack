import { useState, type ChangeEvent, type ReactElement } from 'react';
import type {
  AmexSource,
  CalSource,
  ConfigurableSourceType,
  DiscountSource,
  IsracardSource,
  LeumiSource,
  MaxSource,
  OtsarHahayalSource,
  PayoneerSource,
  PoalimSource,
  SourceConfig,
} from './source-types.js';

type FieldProps = {
  label: string;
  name: string;
  value: string;
  required?: boolean;
  password?: boolean;
  onChange(e: ChangeEvent<HTMLInputElement>): void;
};

function Field({ label, name, value, required, password, onChange }: FieldProps): ReactElement {
  const [show, setShow] = useState(false);
  return (
    <div style={{ marginBottom: 8 }}>
      <label htmlFor={name} style={{ display: 'block', marginBottom: 2 }}>
        {label}
        {required && ' *'}
      </label>
      <div style={{ display: 'flex', gap: 4 }}>
        <input
          id={name}
          name={name}
          type={password && !show ? 'password' : 'text'}
          value={value}
          required={required}
          onChange={onChange}
          style={{ flex: 1, padding: '4px 8px' }}
        />
        {password && (
          <button
            type="button"
            onClick={() => setShow(s => !s)}
            aria-label={show ? 'Hide' : 'Show'}
          >
            {show ? 'Hide' : 'Show'}
          </button>
        )}
      </div>
    </div>
  );
}

/** Which accounts a source scrapes is set per account, on the Accounts tab. */
function AccountsTabHint(): ReactElement {
  return (
    <p style={{ fontSize: '0.85em', color: '#6b7280', margin: '8px 0 0' }}>
      Choose which accounts to scrape on the Accounts tab.
    </p>
  );
}

type PoalimFormProps = {
  initial?: Partial<PoalimSource>;
  onSave(data: Omit<PoalimSource, 'id' | 'type'>): void;
  onCancel(): void;
};

export function PoalimForm({ initial = {}, onSave, onCancel }: PoalimFormProps): ReactElement {
  const [fields, setFields] = useState({
    nickname: initial.nickname ?? '',
    userCode: initial.userCode ?? '',
    password: initial.password ?? '',
    isBusinessAccount: initial.options?.isBusinessAccount ?? false,
    fetchSecurities: initial.options?.fetchSecurities ?? false,
    fetchDepositsTaxEvents: initial.options?.fetchDepositsTaxEvents ?? false,
  });

  function set(e: ChangeEvent<HTMLInputElement>) {
    setFields(f => ({ ...f, [e.target.name]: e.target.value }));
  }

  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        // Ignored entries an older vault listed, still waiting for Poalim to list their accounts.
        const { ignoredAccountNumbers, ignoredBranchNumbers } = initial.options ?? {};
        const opts = {
          isBusinessAccount: fields.isBusinessAccount ?? false,
          fetchSecurities: fields.fetchSecurities ?? false,
          fetchDepositsTaxEvents: fields.fetchDepositsTaxEvents ?? false,
          ...(ignoredAccountNumbers && { ignoredAccountNumbers }),
          ...(ignoredBranchNumbers && { ignoredBranchNumbers }),
        };
        const hasOpts = Object.values(opts).some(v => v !== undefined);
        onSave({
          nickname: fields.nickname || undefined,
          userCode: fields.userCode,
          password: fields.password,
          options: hasOpts ? opts : undefined,
        });
      }}
    >
      <Field label="Nickname" name="nickname" value={fields.nickname} onChange={set} />
      <Field label="User Code" name="userCode" value={fields.userCode} required onChange={set} />
      <Field
        label="Password"
        name="password"
        value={fields.password}
        required
        password
        onChange={set}
      />
      <div style={{ marginBottom: 8 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <input
            type="checkbox"
            checked={fields.isBusinessAccount}
            onChange={e => setFields(f => ({ ...f, isBusinessAccount: e.target.checked }))}
          />
          Business account
        </label>
      </div>
      <div style={{ marginBottom: 8 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <input
            type="checkbox"
            checked={fields.fetchSecurities}
            onChange={e => setFields(f => ({ ...f, fetchSecurities: e.target.checked }))}
          />
          Fetch securities portfolio (info + activity)
        </label>
      </div>
      <div style={{ marginBottom: 8 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <input
            type="checkbox"
            checked={fields.fetchDepositsTaxEvents}
            onChange={e => setFields(f => ({ ...f, fetchDepositsTaxEvents: e.target.checked }))}
          />
          Fetch deposits tax events (interest &amp; withholding)
        </label>
      </div>
      <AccountsTabHint />
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button type="submit">Save</button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

type DiscountFormProps = {
  initial?: Partial<DiscountSource>;
  onSave(data: Omit<DiscountSource, 'id' | 'type'>): void;
  onCancel(): void;
};

export function DiscountForm({ initial = {}, onSave, onCancel }: DiscountFormProps): ReactElement {
  const [fields, setFields] = useState({
    nickname: initial.nickname ?? '',
    ID: initial.ID ?? '',
    password: initial.password ?? '',
    code: initial.code ?? '',
  });

  function set(e: ChangeEvent<HTMLInputElement>) {
    setFields(f => ({ ...f, [e.target.name]: e.target.value }));
  }

  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        onSave({
          nickname: fields.nickname || undefined,
          ID: fields.ID,
          password: fields.password,
          code: fields.code || undefined,
        });
      }}
    >
      <Field label="Nickname" name="nickname" value={fields.nickname} onChange={set} />
      <Field label="ID" name="ID" value={fields.ID} required onChange={set} />
      <Field
        label="Password"
        name="password"
        value={fields.password}
        required
        password
        onChange={set}
      />
      <Field label="Code" name="code" value={fields.code} onChange={set} />
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button type="submit">Save</button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

type IsracardAmexFormProps = {
  sourceType: 'isracard' | 'amex';
  initial?: Partial<IsracardSource | AmexSource>;
  onSave(data: Omit<IsracardSource | AmexSource, 'id' | 'type'>): void;
  onCancel(): void;
};

export function IsracardAmexForm({
  initial = {},
  onSave,
  onCancel,
}: IsracardAmexFormProps): ReactElement {
  const [fields, setFields] = useState({
    nickname: initial.nickname ?? '',
    ownerId: initial.ownerId ?? '',
    password: initial.password ?? '',
    last6Digits: initial.last6Digits ?? '',
  });

  function set(e: ChangeEvent<HTMLInputElement>) {
    setFields(f => ({ ...f, [e.target.name]: e.target.value }));
  }

  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        const cardNumberMapping = initial.options?.cardNumberMapping;
        onSave({
          nickname: fields.nickname || undefined,
          ownerId: fields.ownerId,
          password: fields.password,
          last6Digits: fields.last6Digits,
          options: cardNumberMapping ? { cardNumberMapping } : undefined,
        });
      }}
    >
      <Field label="Nickname" name="nickname" value={fields.nickname} onChange={set} />
      <Field label="Owner ID" name="ownerId" value={fields.ownerId} required onChange={set} />
      <Field
        label="Password"
        name="password"
        value={fields.password}
        required
        password
        onChange={set}
      />
      <Field
        label="Last 6 Digits"
        name="last6Digits"
        value={fields.last6Digits}
        required
        onChange={set}
      />
      <AccountsTabHint />
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button type="submit">Save</button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

type CalFormProps = {
  initial?: Partial<CalSource>;
  onSave(data: Omit<CalSource, 'id' | 'type'>): void;
  onCancel(): void;
};

export function CalForm({ initial = {}, onSave, onCancel }: CalFormProps): ReactElement {
  const [fields, setFields] = useState({
    nickname: initial.nickname ?? '',
    username: initial.username ?? '',
    password: initial.password ?? '',
    last4Digits: initial.last4Digits ?? '',
  });

  function set(e: ChangeEvent<HTMLInputElement>) {
    setFields(f => ({ ...f, [e.target.name]: e.target.value }));
  }

  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        onSave({
          nickname: fields.nickname || undefined,
          username: fields.username,
          password: fields.password,
          last4Digits: fields.last4Digits,
        });
      }}
    >
      <Field label="Nickname" name="nickname" value={fields.nickname} onChange={set} />
      <Field label="Username" name="username" value={fields.username} required onChange={set} />
      <Field
        label="Password"
        name="password"
        value={fields.password}
        required
        password
        onChange={set}
      />
      <Field
        label="Last 4 Digits"
        name="last4Digits"
        value={fields.last4Digits}
        required
        onChange={set}
      />
      <AccountsTabHint />
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button type="submit">Save</button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

type MaxFormProps = {
  initial?: Partial<MaxSource>;
  onSave(data: Omit<MaxSource, 'id' | 'type'>): void;
  onCancel(): void;
};

export function MaxForm({ initial = {}, onSave, onCancel }: MaxFormProps): ReactElement {
  const [fields, setFields] = useState({
    nickname: initial.nickname ?? '',
    username: initial.username ?? '',
    password: initial.password ?? '',
  });

  function set(e: ChangeEvent<HTMLInputElement>) {
    setFields(f => ({ ...f, [e.target.name]: e.target.value }));
  }

  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        onSave({
          nickname: fields.nickname || undefined,
          username: fields.username,
          password: fields.password,
        });
      }}
    >
      <Field label="Nickname" name="nickname" value={fields.nickname} onChange={set} />
      <Field label="Username" name="username" value={fields.username} required onChange={set} />
      <Field
        label="Password"
        name="password"
        value={fields.password}
        required
        password
        onChange={set}
      />
      <AccountsTabHint />
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button type="submit">Save</button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

type OtsarHahayalFormProps = {
  initial?: Partial<OtsarHahayalSource>;
  onSave(data: Omit<OtsarHahayalSource, 'id' | 'type'>): void;
  onCancel(): void;
};

export function OtsarHahayalForm({
  initial = {},
  onSave,
  onCancel,
}: OtsarHahayalFormProps): ReactElement {
  const [fields, setFields] = useState({
    nickname: initial.nickname ?? '',
    userCode: initial.userCode ?? '',
    password: initial.password ?? '',
  });

  function set(e: ChangeEvent<HTMLInputElement>) {
    setFields(f => ({ ...f, [e.target.name]: e.target.value }));
  }

  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        onSave({
          nickname: fields.nickname || undefined,
          userCode: fields.userCode,
          password: fields.password,
        });
      }}
    >
      <Field label="Nickname" name="nickname" value={fields.nickname} onChange={set} />
      <Field label="User Code" name="userCode" value={fields.userCode} required onChange={set} />
      <Field
        label="Password"
        name="password"
        value={fields.password}
        required
        password
        onChange={set}
      />
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button type="submit">Save</button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

type LeumiFormProps = {
  initial?: Partial<LeumiSource>;
  onSave(data: Omit<LeumiSource, 'id' | 'type'>): void;
  onCancel(): void;
};

export function LeumiForm({ initial = {}, onSave, onCancel }: LeumiFormProps): ReactElement {
  const [fields, setFields] = useState({
    nickname: initial.nickname ?? '',
    username: initial.username ?? '',
    password: initial.password ?? '',
  });

  function set(e: ChangeEvent<HTMLInputElement>) {
    setFields(f => ({ ...f, [e.target.name]: e.target.value }));
  }

  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        onSave({
          nickname: fields.nickname || undefined,
          username: fields.username,
          password: fields.password,
        });
      }}
    >
      <Field label="Nickname" name="nickname" value={fields.nickname} onChange={set} />
      <Field label="Username" name="username" value={fields.username} required onChange={set} />
      <Field
        label="Password"
        name="password"
        value={fields.password}
        required
        password
        onChange={set}
      />
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button type="submit">Save</button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/**
 * A full path, as the server will accept it: `/…`, `~` or `~/…`, or a Windows drive or share.
 * The server makes the final check (and also refuses a folder inside the app's own checkout);
 * this only catches the common slip of a path without its leading `/` before saving.
 */
const FULL_PATH = /^(\/|~([\\/]|$)|[A-Za-z]:[\\/]|\\\\)/;

export function profileDirProblem(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed === '' || FULL_PATH.test(trimmed)) return null;
  return `"${trimmed}" is not a full path: it would be created inside the folder this app runs from. Start it with / or ~/, for example ~/.accounter/payoneer-profile.`;
}

type PayoneerFormProps = {
  initial?: Partial<PayoneerSource>;
  onSave(data: Omit<PayoneerSource, 'id' | 'type'>): void;
  onCancel(): void;
};

export function PayoneerForm({ initial = {}, onSave, onCancel }: PayoneerFormProps): ReactElement {
  const [fields, setFields] = useState({
    nickname: initial.nickname ?? '',
    username: initial.username ?? '',
    password: initial.password ?? '',
    profileDir: initial.profileDir ?? '',
  });
  const profileDirError = profileDirProblem(fields.profileDir);

  function set(e: ChangeEvent<HTMLInputElement>) {
    setFields(f => ({ ...f, [e.target.name]: e.target.value }));
  }

  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        if (profileDirError) return;
        onSave({
          nickname: fields.nickname || undefined,
          username: fields.username,
          password: fields.password,
          // Sent even when empty: an emptied field clears a folder set before.
          profileDir: fields.profileDir.trim(),
        });
      }}
    >
      <p style={{ marginTop: 0 }}>
        A Payoneer run always opens a browser window, even with &quot;Show browser&quot; off. The
        email and password are filled in for you; complete the checks Payoneer asks for (a
        verification code, a picture check, an email confirmation) in that window.
      </p>
      <Field label="Nickname" name="nickname" value={fields.nickname} onChange={set} />
      <Field label="Email" name="username" value={fields.username} required onChange={set} />
      <Field
        label="Password"
        name="password"
        value={fields.password}
        required
        password
        onChange={set}
      />
      <Field
        label="Browser profile folder (optional)"
        name="profileDir"
        value={fields.profileDir}
        onChange={set}
      />
      {profileDirError && (
        <p role="alert" className="field-error">
          {profileDirError}
        </p>
      )}
      <p style={{ fontSize: '0.9em', marginTop: 0 }}>
        With a folder, the browser profile is kept there between runs, so Payoneer can recognise
        this computer and skip most checks next time. The folder holds your Payoneer session and is
        not encrypted like the vault: give a full path to a private folder outside this app&apos;s
        code, for example <code>~/.accounter/payoneer-profile</code>. Leave it empty to start from a
        blank browser every run.
      </p>
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button type="submit">Save</button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

type SourceFormProps = {
  sourceType: ConfigurableSourceType;
  initial?: Partial<SourceConfig>;
  onSave(data: Omit<SourceConfig, 'id' | 'type'>): void;
  onCancel(): void;
};

export function SourceForm({
  sourceType,
  initial,
  onSave,
  onCancel,
}: SourceFormProps): ReactElement {
  switch (sourceType) {
    case 'poalim':
      return (
        <PoalimForm
          initial={initial as Partial<PoalimSource>}
          onSave={onSave}
          onCancel={onCancel}
        />
      );
    case 'discount':
      return (
        <DiscountForm
          initial={initial as Partial<DiscountSource>}
          onSave={onSave}
          onCancel={onCancel}
        />
      );
    case 'isracard':
    case 'amex':
      return (
        <IsracardAmexForm
          sourceType={sourceType}
          initial={initial as Partial<IsracardSource>}
          onSave={onSave}
          onCancel={onCancel}
        />
      );
    case 'cal':
      return (
        <CalForm initial={initial as Partial<CalSource>} onSave={onSave} onCancel={onCancel} />
      );
    case 'max':
      return (
        <MaxForm initial={initial as Partial<MaxSource>} onSave={onSave} onCancel={onCancel} />
      );
    case 'leumi':
      return (
        <LeumiForm initial={initial as Partial<LeumiSource>} onSave={onSave} onCancel={onCancel} />
      );
    case 'payoneer':
      return (
        <PayoneerForm
          initial={initial as Partial<PayoneerSource>}
          onSave={onSave}
          onCancel={onCancel}
        />
      );
    case 'otsar-hahayal':
      return (
        <OtsarHahayalForm
          initial={initial as Partial<OtsarHahayalSource>}
          onSave={onSave}
          onCancel={onCancel}
        />
      );
  }
}
