import { useId, type ReactElement } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { BusinessTripExpenseCategories, EmployeeExpenseScope } from '../../../gql/schema-types.js';
import { TRIP_CATEGORY_LABELS } from '../../../helpers/business-trips.js';
import { useSaveExpenseType } from '../../../hooks/use-expense-settings.js';
import { useGetTaxCategories } from '../../../hooks/use-get-tax-categories.js';
import { t } from '../../../i18n/index.js';
import { ComboBox } from '../../common/inputs/combo-box.js';
import { Button } from '../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog.js';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '../../ui/form.js';
import { Input } from '../../ui/input.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select.js';
import { Spinner } from '../../ui/spinner.js';
import { Switch } from '../../ui/switch.js';
import { SCOPE_LABELS } from '../labels.js';

export type EditedType = {
  readonly id: string;
  readonly name: string;
  readonly scope: EmployeeExpenseScope;
  readonly tripCategory: BusinessTripExpenseCategories | null | undefined;
  readonly needsReceipt: boolean;
  readonly isActive: boolean;
  readonly taxCategory: { readonly id: string; readonly name: string } | null | undefined;
};

const schema = z
  .object({
    name: z.string().trim().min(1, t('Write a name')),
    scope: z.enum(EmployeeExpenseScope),
    tripCategory: z.enum(BusinessTripExpenseCategories).nullable(),
    taxCategoryId: z.string().nullable(),
    needsReceipt: z.boolean(),
    isActive: z.boolean(),
  })
  .refine(({ scope, tripCategory }) => scope === EmployeeExpenseScope.Local || !!tripCategory, {
    path: ['tripCategory'],
    message: t('Choose what it counts as on a trip'),
  });

type Values = z.infer<typeof schema>;

/** Adds a type of expense, or changes one. Mounted is open. */
export function ExpenseTypeDialog({
  type,
  onClose,
  onSaved,
}: {
  /** null for a new type */
  type: EditedType | null;
  onClose: () => void;
  onSaved: () => void;
}): ReactElement {
  const formId = useId();
  const { selectableTaxCategories } = useGetTaxCategories();
  const { fetching, saveExpenseType } = useSaveExpenseType();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: type?.name ?? '',
      scope: type?.scope ?? EmployeeExpenseScope.Both,
      tripCategory: type?.tripCategory ?? (type ? null : BusinessTripExpenseCategories.Other),
      taxCategoryId: type?.taxCategory?.id ?? null,
      needsReceipt: type?.needsReceipt ?? true,
      isActive: type?.isActive ?? true,
    },
  });
  const scope = useWatch({ control: form.control, name: 'scope' });

  async function save(values: Values): Promise<void> {
    const saved = await saveExpenseType({
      ...values,
      id: type?.id ?? null,
      tripCategory: values.scope === EmployeeExpenseScope.Local ? null : values.tripCategory,
      taxCategoryId: values.scope === EmployeeExpenseScope.Trip ? null : values.taxCategoryId,
    });
    if (saved) {
      onSaved();
      onClose();
    }
  }

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{type ? t('Change the type') : t('Add a type of expense')}</DialogTitle>
          <DialogDescription>
            {t('Employees choose from these when they send in an expense.')}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            id={formId}
            onSubmit={form.handleSubmit(save)}
            className="grid items-start gap-4 sm:grid-cols-2"
          >
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem className="sm:col-span-2">
                  <FormLabel>{t('Name')}</FormLabel>
                  <FormControl>
                    <Input {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="scope"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Used for')}</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {Object.entries(SCOPE_LABELS).map(([value, label]) => (
                        <SelectItem key={value} value={value}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            {scope !== EmployeeExpenseScope.Local && (
              <FormField
                control={form.control}
                name="tripCategory"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('On a trip it counts as')}</FormLabel>
                    <Select value={field.value ?? ''} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger className="w-full" ref={field.ref}>
                          <SelectValue placeholder={t('Choose')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {Object.entries(TRIP_CATEGORY_LABELS).map(([value, label]) => (
                          <SelectItem key={value} value={value}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormDescription>{t('Each has its own tax ceiling.')}</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
            {scope !== EmployeeExpenseScope.Trip && (
              <FormField
                control={form.control}
                name="taxCategoryId"
                render={({ field }) => (
                  <FormItem className="sm:col-span-2">
                    <FormLabel>{t('Tax category of office expenses')}</FormLabel>
                    <ComboBox
                      {...field}
                      data={selectableTaxCategories}
                      value={field.value}
                      onChange={field.onChange}
                      formPart
                      clearable
                      placeholder={t('Choose')}
                    />
                    <FormDescription>
                      {t(
                        'Without one, the bookkeeper chooses it on the charge of every such expense. Expenses of a trip go to the tax category of business trips.',
                      )}
                    </FormDescription>
                  </FormItem>
                )}
              />
            )}
            <FormField
              control={form.control}
              name="needsReceipt"
              render={({ field }) => (
                <FormItem className="flex items-center gap-3">
                  <FormControl>
                    <Switch checked={field.value} onCheckedChange={field.onChange} />
                  </FormControl>
                  <FormLabel>{t('Needs a receipt')}</FormLabel>
                </FormItem>
              )}
            />
            {type && (
              <FormField
                control={form.control}
                name="isActive"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-3">
                    <FormControl>
                      <Switch checked={field.value} onCheckedChange={field.onChange} />
                    </FormControl>
                    <FormLabel>{t('Offered to employees')}</FormLabel>
                  </FormItem>
                )}
              />
            )}
          </form>
        </Form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="submit" form={formId} disabled={fetching}>
            {fetching && <Spinner />}
            {t('Save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
