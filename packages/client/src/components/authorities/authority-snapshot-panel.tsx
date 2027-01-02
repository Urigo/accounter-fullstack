import { useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, FileDown, Plus, Trash2 } from 'lucide-react';
import { useFieldArray, useForm, type Path, type UseFormReturn } from 'react-hook-form';
import { graphql } from 'react-relay';
import { formatTimelessDate, type TimelessDateString } from '../../helpers/dates.js';
import {
  useConfirmAuthoritySnapshot,
  useDiscardAuthoritySnapshot,
  useLoadAuthoritySnapshot,
  useReadAuthorityDocument,
  useReplaceAuthoritySnapshotRows,
} from '../../hooks/use-authority-records.js';
import { useDownloadAuthorityFile } from '../../hooks/use-download-authority-file.js';
import { t, tc } from '../../i18n/index.js';
import { serverText } from '../../i18n/server-text.js';
import { cn } from '../../lib/utils.js';
import type { AuthoritySnapshotPanelQuery } from '../../relay/__generated__/AuthoritySnapshotPanelQuery.graphql.js';
import { useSectionQuery } from '../../relay/section-query.js';
import { FormPanel, FormPanelForm } from '../common/form-panel/form-panel.js';
import { LoadErrorAlert } from '../common/load-error-alert.js';
import { AccounterSpinner } from '../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../ui/alert.js';
import { Button } from '../ui/button.js';
import { Input } from '../ui/input.js';
import { Label } from '../ui/label.js';
import { Spinner } from '../ui/spinner.js';
import { Textarea } from '../ui/textarea.js';
import {
  ACCOUNT_KINDS,
  CAPTURE_METHOD_LABELS,
  columnsOf,
  emptyRow,
  emptySnapshotValues,
  formToRowsInput,
  KIND_LABELS,
  labelOf,
  ROW_TARGET_LABELS,
  ROW_TARGETS,
  ROWS_FIELD,
  rowsToForm,
  SNAPSHOT_STATUS_CLASSES,
  SNAPSHOT_STATUS_LABELS,
  type AccountKind,
  type RowColumn,
  type RowProblem,
  type RowTarget,
  type SnapshotFormValues,
} from './helpers.js';

const snapshotQuery = graphql`
  query AuthoritySnapshotPanelQuery($id: UUID!) {
    authoritySnapshot(id: $id) {
      id
      accountKind
      asOfDate
      periodFrom
      periodTo
      status
      captureMethod
      note
      printedBalance
      printedOpeningBalance
      view {
        key
        title
        location
        mode
        targets
        forms
      }
      check {
        passed
        issues {
          code
          message
          row
        }
      }
      rows {
        balanceLines {
          id
          taxYear
          topicCode
          topicLabel
          charge
          interestAndLinkage
          fines
          reliefs
          payments
          balance
        }
        events {
          id
          valueDate
          registrationDate
          eventCode
          eventLabel
          meaning
          period
          taxYear
          topicCode
          topicLabel
          amount
          reference
        }
        filings {
          id
          form
          periodFrom
          periodTo
          taxYear
          required
          filed
          transmittedAt
          filedAt
          daysLate
          assessmentType
          version
          amountDue
          figures {
            name
            value
          }
          reference
        }
        notices {
          id
          noticeType
          issuedAt
          dueAt
          period
          taxYear
          amount
          state
          reference
        }
        facts {
          id
          key
          value
          validFrom
        }
      }
      files {
        id
        fileName
        sizeBytes
      }
    }
  }
`;

/** A page of an authority, as much of it as the panel needs. */
export type PanelView = {
  readonly key: string;
  readonly accountKind: string;
  readonly title: string;
  readonly location: string;
  readonly mode: string;
  readonly targets: readonly string[];
  readonly forms: readonly string[];
  readonly automatic: boolean;
};

/** What the panel opens on: a snapshot that exists, or a new one, with the page already chosen. */
export type SnapshotPanelTarget = { snapshotId: string } | { kind?: AccountKind; viewKey?: string };

type Props = {
  target: SnapshotPanelTarget;
  views: readonly PanelView[];
  /** Whether the person may load, correct, confirm and remove. */
  canEdit: boolean;
  onClose: () => void;
  /** Called after anything was stored, to read the page again. */
  onChanged: () => void;
};

const FIELD =
  'h-8 w-full rounded-md border border-gray-200 bg-white px-2 text-sm disabled:bg-gray-50 disabled:text-gray-700';

const today = (): string => new Date().toISOString().slice(0, 10);

/**
 * The side panel a snapshot is loaded, checked and confirmed in. A new one starts from an exported
 * page, which Accounter reads, or from rows a person types; either way it is a draft until somebody
 * confirms it.
 */
export function AuthoritySnapshotPanel({
  target,
  views,
  canEdit,
  onClose,
  onChanged,
}: Props): ReactElement {
  const [snapshotId, setSnapshotId] = useState<string | null>(
    'snapshotId' in target ? target.snapshotId : null,
  );
  if (snapshotId) {
    return (
      <StoredSnapshot id={snapshotId} canEdit={canEdit} onClose={onClose} onChanged={onChanged} />
    );
  }
  return (
    <NewSnapshot
      target={'snapshotId' in target ? {} : target}
      views={views}
      onClose={onClose}
      onStored={id => {
        onChanged();
        setSnapshotId(id);
      }}
    />
  );
}

// ----- a new snapshot -----

function NewSnapshot({
  target,
  views,
  onClose,
  onStored,
}: {
  target: { kind?: AccountKind; viewKey?: string };
  views: readonly PanelView[];
  onClose: () => void;
  onStored: (id: string) => void;
}): ReactElement {
  const loadable = useMemo(() => views.filter(view => !view.automatic), [views]);
  const [kind, setKind] = useState<string>(
    target.kind ?? loadable.find(view => view.key === target.viewKey)?.accountKind ?? '',
  );
  const [viewKey, setViewKey] = useState<string>(target.viewKey ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [asOfDate, setAsOfDate] = useState<string>(today());
  const [problems, setProblems] = useState<RowProblem[]>([]);
  const { fetching: reading, readAuthorityDocument } = useReadAuthorityDocument();
  const { fetching: saving, loadAuthoritySnapshot } = useLoadAuthoritySnapshot();

  const kinds = ACCOUNT_KINDS.filter(value => loadable.some(view => view.accountKind === value));
  const viewsOfKind = loadable.filter(view => view.accountKind === kind);
  const view = viewsOfKind.find(candidate => candidate.key === viewKey) ?? null;

  async function read(): Promise<void> {
    if (!view || !file) {
      return;
    }
    const stored = await readAuthorityDocument({
      input: {
        accountKind: view.accountKind as AccountKind,
        viewKey: view.key,
        asOfDate: asOfDate ? (asOfDate as TimelessDateString) : undefined,
      },
      file,
    });
    if (stored) {
      onStored(stored.id);
    }
  }

  async function save(values: SnapshotFormValues): Promise<void> {
    if (!view) {
      return;
    }
    const { input, problems: found } = formToRowsInput(values, view.targets, view.forms);
    setProblems(found);
    if (found.length > 0) {
      return;
    }
    const stored = await loadAuthoritySnapshot({
      accountKind: view.accountKind as AccountKind,
      viewKey: view.key,
      captureMethod: 'TYPED',
      rows: input,
    });
    if (stored) {
      onStored(stored.id);
    }
  }

  return (
    <FormPanel
      onClose={onClose}
      title={t('Load what an authority shows')}
      description={t('It is saved as a draft, and counts only after you confirm it.')}
      size="xl"
    >
      <div className="flex flex-col gap-4 border-b px-6 py-4">
        <div className="flex flex-wrap gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="snapshot-kind">{tc('authority', 'File')}</Label>
            <select
              id="snapshot-kind"
              className={cn(FIELD, 'w-56')}
              value={kind}
              onChange={event => {
                setKind(event.target.value);
                setViewKey('');
              }}
            >
              <option value="">{t('Choose a file')}</option>
              {kinds.map(value => (
                <option key={value} value={value}>
                  {labelOf(KIND_LABELS, value)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Label htmlFor="snapshot-view">{t('Page')}</Label>
            <select
              id="snapshot-view"
              className={FIELD}
              value={viewKey}
              disabled={!kind}
              onChange={event => setViewKey(event.target.value)}
            >
              <option value="">{t('Choose the page that was exported')}</option>
              {viewsOfKind.map(candidate => (
                <option key={candidate.key} value={candidate.key}>
                  {serverText(candidate.title)}
                </option>
              ))}
            </select>
          </div>
        </div>
        {view && (
          <>
            <p className="text-sm text-hc-fg-2">
              {t('Where it is found:')} <span dir="auto">{serverText(view.location)}</span>
              {' · '}
              {view.mode === 'STATE'
                ? t('A newer export of this page replaces the last one.')
                : t('Every export of this page is kept, and a row that repeats counts once.')}
            </p>
            <div className="flex flex-wrap items-end gap-4 rounded-md border bg-gray-50 p-4">
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <Label htmlFor="snapshot-file">
                  {t('The exported page, as a PDF or a picture')}
                </Label>
                <Input
                  id="snapshot-file"
                  type="file"
                  accept="application/pdf,image/png,image/jpeg,image/webp"
                  onChange={event => setFile(event.target.files?.[0] ?? null)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="snapshot-file-date">{t('Exported on')}</Label>
                <Input
                  id="snapshot-file-date"
                  type="date"
                  className="w-40"
                  value={asOfDate}
                  max={today()}
                  onChange={event => setAsOfDate(event.target.value)}
                />
              </div>
              <Button type="button" disabled={!file || reading} onClick={() => void read()}>
                {reading && <Spinner />}
                {t('Read the page')}
              </Button>
              <p className="basis-full text-xs text-hc-fg-2">
                {t(
                  'Accounter reads the page into a draft and keeps the file. A reading can be wrong, so check every row before you confirm. Or type the rows below.',
                )}
              </p>
            </div>
          </>
        )}
      </div>
      {view ? (
        <SnapshotForm
          key={view.key}
          view={view}
          initial={emptySnapshotValues(today())}
          saving={saving}
          submitLabel={t('Save as a draft')}
          problems={problems}
          onSubmit={save}
        />
      ) : (
        <p className="p-6 text-sm text-hc-fg-2">
          {t('Choose the file and the page to load. The list of exports that are due names them.')}
        </p>
      )}
    </FormPanel>
  );
}

// ----- a snapshot that exists -----

function StoredSnapshot({
  id,
  canEdit,
  onClose,
  onChanged,
}: {
  id: string;
  canEdit: boolean;
  onClose: () => void;
  onChanged: () => void;
}): ReactElement {
  const [{ data, fetching, error }, refetch] = useSectionQuery<AuthoritySnapshotPanelQuery>(
    snapshotQuery,
    { id },
    { asAnswered: true, quiet: true },
  );
  // The form starts over from what the server holds after each save.
  const [version, setVersion] = useState(0);
  const [problems, setProblems] = useState<RowProblem[]>([]);
  const [removing, setRemoving] = useState(false);
  const { fetching: saving, replaceAuthoritySnapshotRows } = useReplaceAuthoritySnapshotRows();
  const { fetching: confirming, confirmAuthoritySnapshot } = useConfirmAuthoritySnapshot();
  const { fetching: discarding, discardAuthoritySnapshot } = useDiscardAuthoritySnapshot();
  const { downloadingId, downloadAuthorityFile } = useDownloadAuthorityFile();

  const snapshot = data?.authoritySnapshot ?? null;
  const initial = useMemo<SnapshotFormValues | null>(
    () =>
      snapshot
        ? {
            asOfDate: snapshot.asOfDate,
            periodFrom: snapshot.periodFrom ?? '',
            periodTo: snapshot.periodTo ?? '',
            printedBalance: snapshot.printedBalance == null ? '' : String(snapshot.printedBalance),
            printedOpeningBalance:
              snapshot.printedOpeningBalance == null ? '' : String(snapshot.printedOpeningBalance),
            note: snapshot.note ?? '',
            ...rowsToForm(snapshot.rows, snapshot.view.targets, snapshot.view.forms),
          }
        : null,
    [snapshot],
  );

  if (!snapshot || !initial) {
    return (
      <FormPanel onClose={onClose} title={t('Snapshot')} size="xl">
        <div className="flex flex-col items-center gap-4 p-10">
          <LoadErrorAlert error={error} title={t('Could not load the snapshot')} />
          {fetching && <AccounterSpinner className="size-16" />}
          {!fetching && !error && <p>{t('This snapshot was not found.')}</p>}
        </div>
      </FormPanel>
    );
  }

  const { view, check } = snapshot;
  const isDraft = snapshot.status === 'DRAFT';
  const editable = canEdit && isDraft;

  async function save(values: SnapshotFormValues): Promise<void> {
    const { input, problems: found } = formToRowsInput(values, view.targets, view.forms);
    setProblems(found);
    if (found.length > 0) {
      return;
    }
    if (await replaceAuthoritySnapshotRows(id, input)) {
      await refetch();
      setVersion(current => current + 1);
      onChanged();
    }
  }

  async function confirm(): Promise<void> {
    if (await confirmAuthoritySnapshot(id)) {
      onChanged();
      onClose();
    }
  }

  async function discard(): Promise<void> {
    if (await discardAuthoritySnapshot(id)) {
      onChanged();
      onClose();
    }
  }

  return (
    <FormPanel
      onClose={onClose}
      title={serverText(view.title)}
      size="xl"
      description={
        <>
          <span
            className={cn(
              'rounded-md border px-2 py-0.5 text-xs font-medium',
              SNAPSHOT_STATUS_CLASSES[snapshot.status],
            )}
          >
            {labelOf(SNAPSHOT_STATUS_LABELS, snapshot.status)}
          </span>
          <span>{labelOf(KIND_LABELS, snapshot.accountKind)}</span>
          <bdi dir="ltr">{formatTimelessDate(snapshot.asOfDate)}</bdi>
          <span>{labelOf(CAPTURE_METHOD_LABELS, snapshot.captureMethod)}</span>
        </>
      }
      actions={
        editable &&
        (removing ? (
          <Button
            variant="destructive"
            size="sm"
            disabled={discarding}
            onClick={() => void discard()}
          >
            {discarding && <Spinner />}
            {t('Yes, remove the draft')}
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('Remove the draft')}
            title={t('Remove the draft')}
            onClick={() => setRemoving(true)}
          >
            <Trash2 className="size-4" />
          </Button>
        ))
      }
    >
      <div className="flex flex-col gap-3 border-b px-6 py-4">
        {check.passed ? (
          <p className="flex items-center gap-2 text-sm text-green-800">
            <CheckCircle2 className="size-4" />
            {t('The rows add up to what the page prints.')}
          </p>
        ) : (
          <Alert variant="destructive">
            <AlertTriangle className="size-4" />
            <AlertTitle>{t('The rows do not add up yet, so this cannot be confirmed')}</AlertTitle>
            <AlertDescription>
              <ul className="list-disc ps-5">
                {check.issues.map((issue, index) => (
                  // eslint-disable-next-line @eslint-react/no-array-index-key -- the list is fixed
                  <li key={index} dir="auto">
                    {serverText(issue.message)}
                  </li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        )}
        {snapshot.files.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-hc-fg-2">{t('The page it was read from:')}</span>
            {snapshot.files.map(file => (
              <Button
                key={file.id}
                variant="outline"
                size="sm"
                disabled={downloadingId !== null}
                onClick={() => void downloadAuthorityFile(file.id)}
              >
                {downloadingId === file.id ? <Spinner /> : <FileDown className="size-4" />}
                <bdi>{file.fileName}</bdi>
              </Button>
            ))}
          </div>
        )}
        {!isDraft && (
          <p className="text-sm text-hc-fg-2">
            {t('A confirmed snapshot is kept as it is. To correct it, load a newer one.')}
          </p>
        )}
      </div>
      <SnapshotForm
        key={version}
        view={view}
        initial={initial}
        readOnly={!editable}
        saving={saving}
        submitLabel={t('Save the draft')}
        problems={problems}
        onSubmit={save}
        otherAction={unsaved => (
          <Button
            type="button"
            variant="default"
            disabled={unsaved || !check.passed || confirming || saving}
            title={
              unsaved
                ? t('Save the changes first')
                : check.passed
                  ? undefined
                  : t('The rows do not add up yet')
            }
            onClick={() => void confirm()}
          >
            {confirming && <Spinner />}
            {t('Confirm')}
          </Button>
        )}
      />
    </FormPanel>
  );
}

// ----- the form: the header of the page and its rows -----

function SnapshotForm({
  view,
  initial,
  readOnly = false,
  saving,
  submitLabel,
  problems,
  onSubmit,
  otherAction,
}: {
  view: Pick<PanelView, 'targets' | 'forms'>;
  initial: SnapshotFormValues;
  readOnly?: boolean;
  saving: boolean;
  submitLabel: string;
  problems: readonly RowProblem[];
  onSubmit: (values: SnapshotFormValues) => Promise<void>;
  /** Next to the save button; it gets whether the form holds changes that were not saved. */
  otherAction?: (unsaved: boolean) => ReactNode;
}): ReactElement {
  const form = useForm<SnapshotFormValues>({ defaultValues: initial });
  const targets = ROW_TARGETS.filter(target => view.targets.includes(target));
  const hasBalance = targets.includes('BALANCE_LINES') || targets.includes('EVENTS');
  const unsaved = Object.keys(form.formState.dirtyFields).length > 0;

  const fields = (
    <>
      <section className="grid grid-cols-2 gap-4 py-6 md:grid-cols-5">
        <HeaderField label={t('As shown on')} required>
          <input
            type="date"
            required
            className={FIELD}
            disabled={readOnly}
            {...form.register('asOfDate')}
          />
        </HeaderField>
        <HeaderField label={t('Covers from')}>
          <input
            type="date"
            className={FIELD}
            disabled={readOnly}
            {...form.register('periodFrom')}
          />
        </HeaderField>
        <HeaderField label={t('Covers to')}>
          <input type="date" className={FIELD} disabled={readOnly} {...form.register('periodTo')} />
        </HeaderField>
        {hasBalance && (
          <HeaderField label={t('Total printed on the page')}>
            <input
              dir="ltr"
              inputMode="decimal"
              className={FIELD}
              disabled={readOnly}
              {...form.register('printedBalance')}
            />
          </HeaderField>
        )}
        {targets.includes('EVENTS') && (
          <HeaderField label={t('Opening balance of the page')}>
            <input
              dir="ltr"
              inputMode="decimal"
              className={FIELD}
              disabled={readOnly}
              {...form.register('printedOpeningBalance')}
            />
          </HeaderField>
        )}
        <div className="col-span-2 flex flex-col gap-1.5 md:col-span-5">
          <Label htmlFor="snapshot-note">{t('Note')}</Label>
          <Textarea id="snapshot-note" rows={2} disabled={readOnly} {...form.register('note')} />
        </div>
        <p className="col-span-2 text-xs text-hc-fg-2 md:col-span-5">
          {t(
            'Write amounts from the side of the business: what it owes is positive, and a payment it made or a credit is negative.',
          )}
        </p>
      </section>
      {problems.length > 0 && (
        <Alert variant="destructive" className="my-4">
          <AlertTriangle className="size-4" />
          <AlertTitle>{t('Some cells cannot be saved as they are')}</AlertTitle>
          <AlertDescription>
            <ul className="list-disc ps-5">
              {problems.slice(0, 12).map(problem => (
                <li key={`${problem.target}-${problem.row}-${problem.column}`}>
                  {t('{rows}, row {row}, {column}: {message}', {
                    rows: ROW_TARGET_LABELS[problem.target],
                    row: problem.row + 1,
                    column: problem.column,
                    message: problem.message,
                  })}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
      {targets.map(target => (
        <RowsEditor
          key={target}
          form={form}
          target={target}
          forms={view.forms}
          readOnly={readOnly}
        />
      ))}
    </>
  );

  if (readOnly) {
    return <div className="min-h-0 flex-1 divide-y overflow-y-auto px-6">{fields}</div>;
  }
  return (
    <FormPanelForm
      form={form}
      onSubmit={onSubmit}
      saving={saving}
      submitLabel={submitLabel}
      otherAction={otherAction ? () => otherAction(unsaved) : undefined}
    >
      {fields}
    </FormPanelForm>
  );
}

function HeaderField({
  label,
  required = false,
  children,
}: {
  label: string;
  required?: boolean;
  children: ReactNode;
}): ReactElement {
  return (
    // oxlint-disable-next-line jsx-a11y/label-has-associated-control -- the field is its child
    <label className="flex flex-col gap-1.5 text-sm font-medium">
      <span>
        {label}
        {required && ' *'}
      </span>
      {children}
    </label>
  );
}

/** The rows of one kind, as a grid a person fills or corrects. */
function RowsEditor({
  form,
  target,
  forms,
  readOnly,
}: {
  form: UseFormReturn<SnapshotFormValues>;
  target: RowTarget;
  forms: readonly string[];
  readOnly: boolean;
}): ReactElement {
  const name = ROWS_FIELD[target];
  const columns = useMemo(() => columnsOf(target, forms), [target, forms]);
  const { fields, append, remove } = useFieldArray({ control: form.control, name });

  return (
    <section className="flex flex-col gap-3 py-6">
      <h3 className="text-sm font-semibold text-hc-fg">
        {ROW_TARGET_LABELS[target]}{' '}
        <span className="font-normal text-hc-fg-2">({fields.length})</span>
      </h3>
      {fields.length > 0 && (
        <div className="overflow-x-auto rounded-md border">
          <table className="text-sm">
            <thead className="bg-gray-50 text-start text-xs text-hc-fg-2">
              <tr>
                <th className="w-10 px-2 py-2 text-start font-medium">#</th>
                {columns.map(column => (
                  <th
                    key={column.name}
                    className="px-1 py-2 text-start font-medium whitespace-nowrap"
                  >
                    {column.label}
                    {column.required && ' *'}
                  </th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {fields.map((field, index) => (
                <tr key={field.id} className="border-t">
                  <td className="px-2 text-xs text-hc-fg-2">{index + 1}</td>
                  {columns.map(column => (
                    <td key={column.name} className="p-1">
                      <Cell
                        form={form}
                        path={`${name}.${index}.${column.name}` as Path<SnapshotFormValues>}
                        column={column}
                        readOnly={readOnly}
                      />
                    </td>
                  ))}
                  <td className="px-1">
                    {!readOnly && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-7"
                        aria-label={t('Remove the row')}
                        onClick={() => remove(index)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!readOnly && (
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => append(emptyRow(columns))}
          >
            <Plus className="size-4" />
            {t('Add a row')}
          </Button>
        </div>
      )}
      {readOnly && fields.length === 0 && <p className="text-sm text-hc-fg-2">{t('No rows')}</p>}
    </section>
  );
}

function Cell({
  form,
  path,
  column,
  readOnly,
}: {
  form: UseFormReturn<SnapshotFormValues>;
  path: Path<SnapshotFormValues>;
  column: RowColumn;
  readOnly: boolean;
}): ReactElement {
  const className = cn(FIELD, column.width);
  const { label } = column;
  if (column.kind === 'select' || column.kind === 'bool') {
    const choices =
      column.kind === 'bool'
        ? [
            { value: 'true', label: t('Yes') },
            { value: 'false', label: t('No') },
          ]
        : (column.options ?? []);
    return (
      <select aria-label={label} className={className} disabled={readOnly} {...form.register(path)}>
        <option value="" />
        {choices.map(choice => (
          <option key={choice.value} value={choice.value}>
            {choice.label}
          </option>
        ))}
      </select>
    );
  }
  if (column.kind === 'date') {
    return (
      <input
        type="date"
        aria-label={label}
        className={className}
        disabled={readOnly}
        {...form.register(path)}
      />
    );
  }
  const numeric = column.kind === 'number' || column.kind === 'int';
  return (
    <input
      aria-label={label}
      className={className}
      disabled={readOnly}
      dir={numeric || column.kind === 'figures' ? 'ltr' : 'auto'}
      inputMode={numeric ? 'decimal' : undefined}
      placeholder={column.kind === 'figures' ? 'outputTax=1700, inputTaxOther=700' : undefined}
      {...form.register(path)}
    />
  );
}
