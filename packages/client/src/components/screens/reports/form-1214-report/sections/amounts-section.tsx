import { useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useFieldArray } from 'react-hook-form';
import { graphql, useFragment } from 'react-relay';
import { zodResolver } from '@hookform/resolvers/zod';
import { t } from '../../../../../i18n/index.js';
import type {
  AmountsSection_report$data,
  AmountsSection_report$key,
} from '../../../../../relay/__generated__/AmountsSection_report.graphql.js';
import { Badge } from '../../../../ui/badge.js';
import { Button } from '../../../../ui/button.js';
import { Form } from '../../../../ui/form.js';
import { Input } from '../../../../ui/input.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../ui/table.js';
import {
  amountEditorRows,
  amountOverrideDraftsFromProfile,
  amountOverridesFormSchema,
  buildAmountOverridesInput,
  newOverrideCodeError,
  overrideAmountError,
  overrideDiffersFromReference,
  overrideInsertIndex,
  RD_TOTAL_CODE,
  rowReferenceAmount,
  type AmountOverridesFormState,
  type AmountReferenceSource,
} from '../editors/amount-overrides.js';
import { numberToText } from '../editors/form-values.js';
import { TableTextField } from '../editors/table-fields.js';
import { useProfileBlockForm } from '../editors/use-profile-block-form.js';
import { EditorActions } from '../profile-editor-parts.js';
import { useForm1214Report } from '../report-context.js';
import { Empty, formatNumber, Section } from './section-layout.js';

const reportFragment = graphql`
  fragment AmountsSection_report on Report1214 {
    id
    profile {
      id
      amountOverrides {
        code
        amount
      }
    }
    amounts {
      code
      amount
      source
      computedAmount
      defaultAmount
      label
    }
  }
`;

type Props = {
  data: AmountsSection_report$key;
};

type Report = AmountsSection_report$data;

/**
 * The record 1000 amounts: what Accounter computes, and the overrides entered by hand. The
 * overrides are edited here and saved as one list; code 165 always follows the R&D investments.
 */
export function Form1214AmountsSection({ data }: Props): ReactElement {
  const { profile, amounts } = useFragment(reportFragment, data);
  // A draft belongs to its year: another year starts a fresh one
  const { year } = useForm1214Report();
  return (
    <Section id="amounts" title={t('Amounts (record 1000)')}>
      <p className="mb-3 text-sm text-muted-foreground">
        {t(
          'An override replaces the computed amount of its code. An override of 0 is kept, not removed: for a code that does not allow zero, it leaves the code out of the report. Remove an override to go back to the computed amount. Code {code} is the total of the R&D investments and always follows them, unless an override was set through the API.',
          { code: RD_TOTAL_CODE },
        )}{' '}
        {t(
          "Code 094 is the year's revenue. Codes 072 and 081 default to 0, and 122, 162 and 263 to their not-applicable value, until an override says otherwise.",
        )}
      </p>
      <AmountsEditor key={year} overrides={profile.amountOverrides} amounts={amounts} />
    </Section>
  );
}

const NEW_CODE_ERROR_ID = 'form-1214-new-override-code-error';
const NEW_AMOUNT_ERROR_ID = 'form-1214-new-override-amount-error';

function AmountsEditor({
  overrides,
  amounts,
}: {
  overrides: Report['profile']['amountOverrides'];
  amounts: Report['amounts'];
}): ReactElement {
  const defaults = useMemo<AmountOverridesFormState>(
    () => ({ overrides: amountOverrideDraftsFromProfile(overrides) }),
    [overrides],
  );
  const { form, saving, onSubmit, cancel } = useProfileBlockForm<AmountOverridesFormState>({
    section: 'amounts',
    blockName: t('amount overrides'),
    defaults,
    resolver: zodResolver(amountOverridesFormSchema),
    toInput: values => {
      const input = buildAmountOverridesInput(values.overrides);
      // The schema ran the same checks; `null` (never expected) sends nothing
      return input.ok ? { amountOverrides: input.value } : null;
    },
  });
  const { fields, insert, remove } = useFieldArray({ control: form.control, name: 'overrides' });
  const { isDirty } = form.formState;

  // The codes do not change once added, so the field array's snapshot is enough for them
  const rows = amountEditorRows(amounts, fields);
  const indexByCode = new Map(fields.map((field, index) => [field.code, index]));

  // The pending new override is deliberately outside the form: it is not part of the block until
  // "Add" checks it and inserts it, and it must not make the block dirty or be validated on Save
  const [newCode, setNewCode] = useState('');
  const [newAmount, setNewAmount] = useState('');
  const [addErrors, setAddErrors] = useState<{ code?: string; amount?: string }>({});

  const addButton = useRef<HTMLButtonElement>(null);

  // `insert` focuses the new override's amount input
  const addOverride = (code: string, amount: string): void => {
    const trimmed = code.trim();
    insert(overrideInsertIndex(fields, trimmed), { code: trimmed, amount });
  };

  // The removed row's button disappears: move the focus to "Add override"
  const removeOverride = (index: number): void => {
    remove(index);
    addButton.current?.focus();
  };

  // Enter adds the pending override instead of submitting the whole block
  const addOnEnter = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      onAdd();
    }
  };

  // The new-override inputs are checked when "Add" is pressed, not while typing
  const onAdd = (): void => {
    const errors = {
      code: newOverrideCodeError(newCode, fields) ?? undefined,
      amount: overrideAmountError(newAmount) ?? undefined,
    };
    setAddErrors(errors);
    if (errors.code || errors.amount) {
      return;
    }
    addOverride(newCode, newAmount);
    setNewCode('');
    setNewAmount('');
  };

  return (
    <Form {...form}>
      <form onSubmit={onSubmit} className="space-y-3" aria-label={t('Amount overrides')}>
        <fieldset disabled={saving} className="min-w-0 space-y-3">
          {rows.length === 0 ? (
            <Empty>{t('No amounts are computed or entered for this year.')}</Empty>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('Code')}</TableHead>
                  <TableHead>{t('Name')}</TableHead>
                  <TableHead className="text-end">{t('Computed / default')}</TableHead>
                  <TableHead className="text-end">{t('Override')}</TableHead>
                  <TableHead>{t('Source')}</TableHead>
                  <TableHead className="w-10">
                    <span className="sr-only">{t('Actions')}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(row => {
                  const index = indexByCode.get(row.code);
                  const reference = rowReferenceAmount(row);
                  return (
                    <TableRow key={row.code} className="align-top">
                      <TableCell className="font-mono">{row.code}</TableCell>
                      <TableCell dir="auto">{row.label ?? ''}</TableCell>
                      <TableCell className="text-end">{formatNumber(reference?.amount)}</TableCell>
                      <TableCell className="text-end">
                        {index === undefined ? (
                          row.readOnly ? (
                            <span className="text-sm text-muted-foreground">
                              {t('From R&D investments')}
                            </span>
                          ) : (
                            <Button
                              type="button"
                              variant="link"
                              size="sm"
                              aria-label={t('Override code {code}', { code: row.code })}
                              onClick={() => addOverride(row.code, numberToText(reference?.amount))}
                            >
                              {t('Override')}
                            </Button>
                          )
                        ) : row.readOnly ? (
                          // An override of 165 can only come from the API: it can be removed, not
                          // edited
                          <span
                            title={t('Remove it to let code {code} follow the R&D investments', {
                              code: RD_TOTAL_CODE,
                            })}
                          >
                            {row.override}
                          </span>
                        ) : (
                          <div className="ms-auto w-36">
                            <TableTextField
                              control={form.control}
                              name={`overrides.${index}.amount`}
                              label={t('Override of code {code}', { code: row.code })}
                              inputMode="decimal"
                              className="text-end"
                            />
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        {index === undefined ? (
                          <SourceBadge source={reference?.source ?? 'COMPUTED'} />
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            <Badge variant="outline">{t('Override')}</Badge>
                            {reference && overrideDiffersFromReference(row) && (
                              <Badge
                                variant="outline"
                                className="border-amber-500 text-amber-700 dark:text-amber-400"
                                title={referenceTitle(reference.source, reference.amount)}
                              >
                                {t('Differs')}
                              </Badge>
                            )}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        {index !== undefined && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={t('Remove the override of code {code}', { code: row.code })}
                            onClick={() => removeOverride(index)}
                          >
                            <Trash2 />
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
          <div className="flex flex-wrap items-start gap-2">
            <div>
              <Input
                inputMode="numeric"
                className="w-24 font-mono"
                placeholder={t('Code')}
                aria-label={t('Code of the new override')}
                aria-invalid={addErrors.code ? true : undefined}
                aria-describedby={addErrors.code ? NEW_CODE_ERROR_ID : undefined}
                value={newCode}
                onChange={event => {
                  setNewCode(event.target.value);
                  setAddErrors(errors => ({ ...errors, code: undefined }));
                }}
                onKeyDown={addOnEnter}
              />
              {addErrors.code && <AddError id={NEW_CODE_ERROR_ID} message={addErrors.code} />}
            </div>
            <div>
              <Input
                inputMode="decimal"
                className="w-36 text-end"
                placeholder={t('Amount')}
                aria-label={t('Amount of the new override')}
                aria-invalid={addErrors.amount ? true : undefined}
                aria-describedby={addErrors.amount ? NEW_AMOUNT_ERROR_ID : undefined}
                value={newAmount}
                onChange={event => {
                  setNewAmount(event.target.value);
                  setAddErrors(errors => ({ ...errors, amount: undefined }));
                }}
                onKeyDown={addOnEnter}
              />
              {addErrors.amount && <AddError id={NEW_AMOUNT_ERROR_ID} message={addErrors.amount} />}
            </div>
            <Button ref={addButton} type="button" variant="outline" size="sm" onClick={onAdd}>
              <Plus /> {t('Add override')}
            </Button>
          </div>
        </fieldset>
        <EditorActions isDirty={isDirty} saving={saving} onCancel={cancel} />
      </form>
    </Form>
  );
}

/** What an override that differs is compared with, as one sentence per source. */
function referenceTitle(source: AmountReferenceSource, amount: number): string {
  const formatted = formatNumber(amount);
  switch (source) {
    case 'REGIME':
      return t('The regime amount is {amount}', { amount: formatted });
    case 'DEFAULT':
      return t('The default amount is {amount}', { amount: formatted });
    default:
      return t('The computed amount is {amount}', { amount: formatted });
  }
}

/** Where a row without an override takes its amount from. */
function SourceBadge({ source }: { source: AmountReferenceSource }): ReactElement {
  switch (source) {
    case 'REGIME':
      return (
        <Badge variant="secondary" title={t("Filled in from the business's tax incentive regimes")}>
          {t('Regime')}
        </Badge>
      );
    case 'DEFAULT':
      return (
        <Badge variant="secondary" title={t("The code's default: add an override to change it")}>
          {t('Default')}
        </Badge>
      );
    default:
      return <Badge variant="secondary">{t('Computed')}</Badge>;
  }
}

function AddError({ id, message }: { id: string; message: string }): ReactElement {
  return (
    <p id={id} className="mt-1 text-xs text-red-500 ">
      {message}
    </p>
  );
}
