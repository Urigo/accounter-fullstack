'use client';

import { useMemo, useState, type ReactElement } from 'react';
import { Pencil } from 'lucide-react';
import type {
  AuditOpinionType,
  IfrsReportingOption,
  Shaam6111HeaderInput,
} from '../../../../gql/schema-types.js';
import { useUpdateShaam6111Settings } from '../../../../hooks/use-update-shaam6111-settings.js';
import { Button } from '../../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../../ui/dialog.js';
import { Input } from '../../../ui/input.js';
import { Label } from '../../../ui/label.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../ui/select.js';
import {
  AUDIT_OPINION_OPTIONS,
  choiceOptionLabel,
  IFRS_REPORTING_OPTIONS,
  ifrsImplementationYearOf,
  type ChoiceOption,
} from './header-labels.js';

/**
 * The header values the dialog starts from: what the report currently uses. `isPartnership` is
 * read only: it comes from the year's 1214 declarations (876).
 */
export type HeaderSettingsValues = {
  isPartnership?: boolean | null;
  partnershipCount?: number | null;
  partnershipProfitShare?: number | null;
  ifrsImplementationYear?: string | null;
  ifrsReportingOption?: IfrsReportingOption | null;
  amountsInThousands?: boolean | null;
  auditOpinionType?: AuditOpinionType | null;
};

/** An answer as the select lists it: its number in the file and the form's text */
const optionLabel = <T extends string>(options: readonly ChoiceOption<T>[], value: T): string => {
  const option = options.find(candidate => candidate.value === value);
  return option ? choiceOptionLabel(option) : value;
};

const booleanText = (value: boolean) => (value ? 'כן' : 'לא');

function EnumField<T extends string>({
  label,
  value,
  options,
  getText,
  onChange,
}: {
  label: string;
  value?: T | null;
  options: readonly T[];
  getText: (value: T) => string;
  onChange: (value: T) => void;
}): ReactElement {
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      <Select value={value ?? undefined} onValueChange={value => onChange(value as T)}>
        <SelectTrigger className="w-full" dir="rtl">
          <SelectValue placeholder="לא הוגדר" />
        </SelectTrigger>
        <SelectContent dir="rtl">
          {options.map(option => (
            <SelectItem key={option} value={option}>
              {getText(option)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function TextField({
  label,
  value,
  onChange,
  type = 'text',
}: {
  label: string;
  value?: string | number | null;
  onChange: (value: string) => void;
  type?: 'text' | 'number';
}): ReactElement {
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      <Input
        type={type}
        aria-label={label}
        value={value ?? ''}
        onChange={event => onChange(event.target.value)}
      />
    </div>
  );
}

/** The header input for a set of values: blank text is `null`, which unsets a field */
function toHeaderInput(values: HeaderSettingsValues): Required<Shaam6111HeaderInput> {
  const text = (value?: string | null) => value?.trim() || null;
  return {
    partnershipCount: values.partnershipCount ?? null,
    partnershipProfitShare: values.partnershipProfitShare ?? null,
    ifrsImplementationYear: text(values.ifrsImplementationYear),
    ifrsReportingOption: values.ifrsReportingOption ?? null,
    amountsInThousands: values.amountsInThousands ?? null,
    auditOpinionType: values.auditOpinionType ?? null,
  };
}

const toInteger = (value: string) => (value.trim() === '' ? null : Number.parseInt(value, 10));
const toDecimal = (value: string) => (value.trim() === '' ? null : Number.parseFloat(value));

/**
 * Edits the 6111 header fields only form 6111 prints. They are stored for the report's year; later
 * years use them until changed, except the audit opinion, which is set every year. Facts other
 * forms share are edited in their home: the business admin settings (industry code, business
 * type, methods) and the year's 1214 profile (IFRS and partnership declarations).
 */
export function HeaderSettingsDialog({
  businessId,
  year,
  initialValues: reportValues,
  onSaved,
}: {
  businessId: string;
  year: number;
  initialValues: HeaderSettingsValues;
  onSaved?: () => void;
}): ReactElement {
  // the report's header carries the file's "no" year (9999) where IFRS is not applied: the form
  // starts with an empty year instead, and an untouched empty year is not saved back as a change
  const initialValues = useMemo(
    () => ({
      ...reportValues,
      ifrsImplementationYear: ifrsImplementationYearOf(reportValues.ifrsImplementationYear),
    }),
    [reportValues],
  );
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<HeaderSettingsValues>(initialValues);
  const { updateShaam6111Settings, fetching } = useUpdateShaam6111Settings();

  const set = <K extends keyof HeaderSettingsValues>(key: K, value: HeaderSettingsValues[K]) =>
    setValues(previous => ({ ...previous, [key]: value }));

  const onOpenChange = (isOpen: boolean) => {
    if (isOpen) {
      setValues(initialValues);
    }
    setOpen(isOpen);
  };

  const onSave = async () => {
    // only the fields the user changed: the dialog starts from the report's effective header
    // (inherited values and defaults), and storing those would pin them to this year
    const initial = toHeaderInput(initialValues);
    const current = toHeaderInput(values);
    const header = Object.fromEntries(
      Object.entries(current).filter(
        ([key, value]) => value !== initial[key as keyof Shaam6111HeaderInput],
      ),
    ) as Shaam6111HeaderInput;
    if (Object.keys(header).length === 0) {
      setOpen(false);
      return;
    }
    const result = await updateShaam6111Settings({ businessId, year, header });
    if (result) {
      setOpen(false);
      onSaved?.();
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="flex items-center gap-2">
          <Pencil className="h-4 w-4" />
          עריכת פרטי הכותרת
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl max-h-screen overflow-y-auto" dir="rtl">
        <DialogHeader>
          <DialogTitle>פרטי כותרת 6111 לשנת {year}</DialogTitle>
          <DialogDescription>
            הערכים נשמרים לשנה זו וחלים גם על השנים הבאות עד לשינוי. חוות דעת המבקר נקבעת לכל שנה
            בנפרד. מספר הענף, סוג העסק ושיטות הדיווח נקבעים בהגדרות הניהול של העסק; תיאור העסק,
            יישום תקני חשבונאות (882) ושותפות (876) נלקחים מפרופיל טופס 1214 של השנה, והמטבע ממטבע
            הספרים.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 py-2">
          <EnumField
            label="חוות דעת המבקר"
            value={values.auditOpinionType}
            options={AUDIT_OPINION_OPTIONS.map(option => option.value)}
            getText={value => optionLabel(AUDIT_OPINION_OPTIONS, value)}
            onChange={value => set('auditOpinionType', value)}
          />
          <EnumField
            label="הסכום באלפי שקלים / דולרים"
            value={values.amountsInThousands == null ? null : String(values.amountsInThousands)}
            options={['true', 'false']}
            getText={value => booleanText(value === 'true')}
            onChange={value => set('amountsInThousands', value === 'true')}
          />
          <EnumField
            label="דווח בחלופה (IFRS), אם הוצהר על יישום תקני חשבונאות (882)"
            value={values.ifrsReportingOption}
            options={IFRS_REPORTING_OPTIONS.map(option => option.value)}
            getText={value => optionLabel(IFRS_REPORTING_OPTIONS, value)}
            onChange={value => set('ifrsReportingOption', value)}
          />
          <TextField
            label="יישום תקני חשבונאות (IFRS) החל משנת המס"
            value={values.ifrsImplementationYear}
            onChange={value => set('ifrsImplementationYear', value)}
          />
          {initialValues.isPartnership && (
            <>
              <TextField
                label="מספר השותפים"
                type="number"
                value={values.partnershipCount}
                onChange={value => set('partnershipCount', toInteger(value))}
              />
              <TextField
                label="חלקי ברווחי השותפות (באחוזים)"
                type="number"
                value={values.partnershipProfitShare}
                onChange={value => set('partnershipProfitShare', toDecimal(value))}
              />
            </>
          )}
        </div>
        <DialogFooter>
          <Button onClick={onSave} disabled={fetching}>
            שמירה
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
