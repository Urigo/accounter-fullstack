import { useContext, useEffect, useState, type ReactElement } from 'react';
import { useForm, type UseFormReturn } from 'react-hook-form';
import { graphql } from 'react-relay';
import { type AdminContextTaxCategoryRole } from '../../gql/graphql.js';
import type {
  AdminContextInput,
  InsertTaxCategoryInput,
  UpdateTaxCategoryInput,
} from '../../gql/schema-types.js';
import { useGetTaxCategories } from '../../hooks/use-get-tax-categories.js';
import { useInsertTaxCategory } from '../../hooks/use-insert-tax-category.js';
import { useUpdateAdminContextTaxCategory } from '../../hooks/use-update-admin-context-tax-category.js';
import { t } from '../../i18n/index.js';
import { UserContext } from '../../providers/index.js';
import type { AdminContextTaxCategoryDialogQuery } from '../../relay/__generated__/AdminContextTaxCategoryDialogQuery.graphql.js';
import { useSectionQuery } from '../../relay/section-query.js';
import { ModifyTaxCategoryFields } from '../common/forms/modify-tax-category-fields.js';
import { ComboBox } from '../common/index.js';
import { Button } from '../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../ui/dialog.js';
import { Form } from '../ui/form.js';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs.js';

const adminContextTaxCategoryDialogQuery = graphql`
  query AdminContextTaxCategoryDialogQuery {
    adminContext {
      id
      taxExpensesTaxCategory {
        id
        sortCode {
          id
          key
        }
      }
    }
  }
`;

type RoleConfig = {
  /** the button and dialog title, and the default name of a new tax category */
  label: string;
  /** what the tax category is for, and where it belongs */
  description: string;
  /** the AdminContextInput field the role is saved to */
  field: keyof Pick<
    AdminContextInput,
    'deferredTaxAssetTaxCategoryId' | 'deferredTaxExpensesTaxCategoryId'
  >;
  /** whether a new tax category takes the sort code of the tax expenses */
  sortCodeOfTaxExpenses: boolean;
};

export const ADMIN_CONTEXT_TAX_CATEGORY_ROLES: Record<AdminContextTaxCategoryRole, RoleConfig> = {
  DEFERRED_TAX_ASSET: {
    label: t('Deferred taxes receivable'),
    description: t(
      'The balance sheet tax category a tax-loss year debits with its deferred tax asset, and a later profitable year credits as the loss is used. It belongs under the debtors sort code.',
    ),
    field: 'deferredTaxAssetTaxCategoryId',
    sortCodeOfTaxExpenses: false,
  },
  DEFERRED_TAX_EXPENSES: {
    label: t('Deferred tax expenses'),
    description: t(
      'The tax category the deferred tax asset is credited against in a tax-loss year, and debited against as the loss is used. It must be on the same sort code as the tax expenses.',
    ),
    field: 'deferredTaxExpensesTaxCategoryId',
    sortCodeOfTaxExpenses: true,
  },
};

type Mode = 'existing' | 'new';

type Props = {
  role: AdminContextTaxCategoryRole;
  /**
   * The charge whose ledger asked for the tax category. Its ledger is not regenerated here: the
   * ledger section shows what the new setting changes, and the user regenerates it from there.
   */
  chargeId?: string;
  onDone?: () => void;
};

/**
 * Sets one of the admin context's tax category roles from a ledger error: pick an existing tax
 * category, or create one. The choice is saved to the admin context. No ledger is regenerated: the
 * asking charge's ledger section, refetched by `onDone`, shows the change, and the user regenerates
 * it.
 */
export function AdminContextTaxCategoryDialog({ role, chargeId, onDone }: Props): ReactElement {
  const { label, description } = ADMIN_CONTEXT_TAX_CATEGORY_ROLES[role];
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          {t('Set {label}', { label })}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg" onClick={event => event.stopPropagation()}>
        <DialogHeader>
          <DialogTitle>{label}</DialogTitle>
          <DialogDescription>
            {description}{' '}
            {chargeId
              ? t(
                  "It is saved in the business settings; regenerate this charge's ledger to apply it.",
                )
              : t('It is saved in the business settings.')}
          </DialogDescription>
        </DialogHeader>
        {/* mounted only while open, so a closed button queries nothing and reopening starts fresh */}
        <AdminContextTaxCategoryForm
          role={role}
          onSaved={() => {
            setOpen(false);
            onDone?.();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function AdminContextTaxCategoryForm({
  role,
  onSaved,
}: Omit<Props, 'onDone' | 'chargeId'> & { onSaved: () => void }): ReactElement {
  const { label, field, sortCodeOfTaxExpenses } = ADMIN_CONTEXT_TAX_CATEGORY_ROLES[role];
  const [mode, setMode] = useState<Mode>('existing');
  const [selectedTaxCategoryId, setSelectedTaxCategoryId] = useState<string | null>(null);
  const [fetchingSortCodes, setFetchingSortCodes] = useState(false);
  // kept once created, so retrying after a failed save does not create a second one
  const [createdTaxCategoryId, setCreatedTaxCategoryId] = useState<string | null>(null);

  const { userContext } = useContext(UserContext);
  const adminBusinessId = userContext?.context.adminBusinessId;
  const { selectableTaxCategories, fetching: fetchingTaxCategories } = useGetTaxCategories();
  const [{ data }] = useSectionQuery<AdminContextTaxCategoryDialogQuery>(
    adminContextTaxCategoryDialogQuery,
    {},
    { pause: !sortCodeOfTaxExpenses },
  );
  const taxExpensesSortCode = data?.adminContext.taxExpensesTaxCategory.sortCode?.key ?? null;

  const { insertTaxCategory, fetching: inserting } = useInsertTaxCategory();
  const { updateAdminContextTaxCategory, fetching: saving } = useUpdateAdminContextTaxCategory();
  const busy = inserting || saving;

  const formManager = useForm<InsertTaxCategoryInput>({ defaultValues: { name: label } });
  const { handleSubmit, setValue, getFieldState } = formManager;

  // prefill the sort code of the tax expenses, unless the user already picked one
  useEffect(() => {
    if (
      sortCodeOfTaxExpenses &&
      taxExpensesSortCode != null &&
      !getFieldState('sortCode').isDirty
    ) {
      setValue('sortCode', taxExpensesSortCode);
    }
  }, [sortCodeOfTaxExpenses, taxExpensesSortCode, getFieldState, setValue]);

  async function assign(taxCategoryId: string) {
    if (!adminBusinessId) {
      return;
    }
    const saved = await updateAdminContextTaxCategory({
      context: { ownerId: adminBusinessId, [field]: taxCategoryId },
    });
    // stay open on failure, so the user can retry; the hook already reported the error
    if (!saved) {
      return;
    }
    onSaved();
  }

  const onCreate = handleSubmit(async fields => {
    let taxCategoryId = createdTaxCategoryId;
    if (!taxCategoryId) {
      const created = await insertTaxCategory({
        fields: {
          ...fields,
          sortCode: fields.sortCode == null ? undefined : Number(fields.sortCode),
        },
      });
      if (!created?.id) {
        return;
      }
      taxCategoryId = created.id;
      setCreatedTaxCategoryId(taxCategoryId);
    }
    await assign(taxCategoryId);
  });

  return (
    <Tabs value={mode} onValueChange={value => setMode(value as Mode)}>
      <TabsList className="w-full">
        <TabsTrigger value="existing">{t('Choose existing')}</TabsTrigger>
        <TabsTrigger value="new">{t('Create new')}</TabsTrigger>
      </TabsList>

      <TabsContent value="existing" className="flex flex-col gap-4 pt-4">
        <ComboBox
          data={selectableTaxCategories}
          value={selectedTaxCategoryId}
          onChange={setSelectedTaxCategoryId}
          placeholder={t('Choose a tax category')}
          disabled={fetchingTaxCategories}
        />
        <DialogFooter>
          <Button
            disabled={!selectedTaxCategoryId || !adminBusinessId || busy}
            onClick={() => selectedTaxCategoryId && assign(selectedTaxCategoryId)}
          >
            {t('Save')}
          </Button>
        </DialogFooter>
      </TabsContent>

      <TabsContent value="new" className="pt-4">
        <Form {...formManager}>
          <form onSubmit={onCreate} className="flex flex-col gap-4">
            <ModifyTaxCategoryFields
              isInsert
              formManager={
                formManager as UseFormReturn<
                  UpdateTaxCategoryInput,
                  unknown,
                  UpdateTaxCategoryInput
                >
              }
              setFetching={setFetchingSortCodes}
              ownerId={adminBusinessId}
            />
            <DialogFooter>
              <Button type="submit" disabled={busy || fetchingSortCodes || !adminBusinessId}>
                {createdTaxCategoryId ? t('Retry saving') : t('Create and save')}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </TabsContent>
    </Tabs>
  );
}
