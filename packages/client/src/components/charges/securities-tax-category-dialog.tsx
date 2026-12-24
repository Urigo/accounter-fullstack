import { useContext, useEffect, useState, type ReactElement } from 'react';
import { useForm, useWatch, type UseFormReturn } from 'react-hook-form';
import { graphql } from 'react-relay';
import { type SecuritiesTaxCategoryKey } from '../../gql/graphql.js';
import type { InsertTaxCategoryInput, UpdateTaxCategoryInput } from '../../gql/schema-types.js';
import { useGetTaxCategories } from '../../hooks/use-get-tax-categories.js';
import { useInsertTaxCategory } from '../../hooks/use-insert-tax-category.js';
import { useUpdateSecuritiesContext } from '../../hooks/use-update-securities-context.js';
import { t } from '../../i18n/index.js';
import { UserContext } from '../../providers/index.js';
import type { SecuritiesTaxCategoryDialogQuery } from '../../relay/__generated__/SecuritiesTaxCategoryDialogQuery.graphql.js';
import { useSectionQuery } from '../../relay/section-query.js';
import { ModifyTaxCategoryFields } from '../common/forms/modify-tax-category-fields.js';
import { ComboBox } from '../common/index.js';
import { Button } from '../ui/button.js';
import { Checkbox } from '../ui/checkbox.js';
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
import { Label } from '../ui/label.js';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs.js';

const securitiesTaxCategoryDialogQuery = graphql`
  query SecuritiesTaxCategoryDialogQuery {
    adminContext {
      id
      securitiesContext {
        id
        sortCode {
          id
          key
          name
        }
      }
    }
  }
`;

/** How each securities tax category is named, also as the default name of a new one */
export const SECURITIES_TAX_CATEGORY_LABELS: Record<SecuritiesTaxCategoryKey, string> = {
  FOREIGN_SECURITIES_FEES: 'Foreign securities fees',
  FOREIGN_DIVIDEND_INCOME: 'Foreign dividend income',
  LOCAL_DIVIDEND_INCOME: 'Local dividend income',
  FOREIGN_DIVIDEND_WITHHOLDING_TAX: 'Foreign dividend withholding tax',
  LOCAL_DIVIDEND_WITHHOLDING_TAX: 'Local dividend withholding tax',
  FOREIGN_BOND_INTEREST_INCOME: 'Foreign bond interest income',
  LOCAL_BOND_INTEREST_INCOME: 'Local bond interest income',
  FOREIGN_BOND_WITHHOLDING_TAX: 'Foreign bond withholding tax',
  LOCAL_BOND_WITHHOLDING_TAX: 'Local bond withholding tax',
  FOREIGN_SECURITIES_SALE_GAIN: 'Gain from sale of foreign securities',
  FOREIGN_SECURITIES_SALE_LOSS: 'Loss from sale of foreign securities',
  FOREIGN_SECURITIES_SALE_EXCHANGE_GAIN: 'Exchange rate gain on sale of foreign securities',
  FOREIGN_SECURITIES_SALE_EXCHANGE_LOSS: 'Exchange rate loss on sale of foreign securities',
  FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT: 'Fair value adjustment of marketable securities',
  FOREIGN_SECURITIES_FAIR_VALUE_GAIN: 'Unrealized gain from fair value of marketable securities',
  FOREIGN_SECURITIES_FAIR_VALUE_LOSS: 'Unrealized loss from fair value of marketable securities',
  FOREIGN_SECURITIES_EXCHANGE_REVALUATION: 'Exchange rate revaluation of investments (non-taxable)',
  FOREIGN_SECURITIES_CLEARING: 'Foreign securities clearing account',
  FINANCIAL_CONSULTANCY: 'Financial consultancy',
};

/** The same names as shown in the interface language; the English above is also what a new category is called */
export const SECURITIES_TAX_CATEGORY_DISPLAY_LABELS: Record<SecuritiesTaxCategoryKey, string> = {
  FOREIGN_SECURITIES_FEES: t('Foreign securities fees'),
  FOREIGN_DIVIDEND_INCOME: t('Foreign dividend income'),
  LOCAL_DIVIDEND_INCOME: t('Local dividend income'),
  FOREIGN_DIVIDEND_WITHHOLDING_TAX: t('Foreign dividend withholding tax'),
  LOCAL_DIVIDEND_WITHHOLDING_TAX: t('Local dividend withholding tax'),
  FOREIGN_BOND_INTEREST_INCOME: t('Foreign bond interest income'),
  LOCAL_BOND_INTEREST_INCOME: t('Local bond interest income'),
  FOREIGN_BOND_WITHHOLDING_TAX: t('Foreign bond withholding tax'),
  LOCAL_BOND_WITHHOLDING_TAX: t('Local bond withholding tax'),
  FOREIGN_SECURITIES_SALE_GAIN: t('Gain from sale of foreign securities'),
  FOREIGN_SECURITIES_SALE_LOSS: t('Loss from sale of foreign securities'),
  FOREIGN_SECURITIES_SALE_EXCHANGE_GAIN: t('Exchange rate gain on sale of foreign securities'),
  FOREIGN_SECURITIES_SALE_EXCHANGE_LOSS: t('Exchange rate loss on sale of foreign securities'),
  FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT: t('Fair value adjustment of marketable securities'),
  FOREIGN_SECURITIES_FAIR_VALUE_GAIN: t('Unrealized gain from fair value of marketable securities'),
  FOREIGN_SECURITIES_FAIR_VALUE_LOSS: t('Unrealized loss from fair value of marketable securities'),
  FOREIGN_SECURITIES_EXCHANGE_REVALUATION: t(
    'Exchange rate revaluation of investments (non-taxable)',
  ),
  FOREIGN_SECURITIES_CLEARING: t('Foreign securities clearing account'),
  FINANCIAL_CONSULTANCY: t('Financial consultancy'),
};

/** The IRS code a new tax category of a key starts with; the user can change it before creating */
const SECURITIES_TAX_CATEGORY_DEFAULT_IRS_CODES: Partial<Record<SecuritiesTaxCategoryKey, number>> =
  {
    // a balance sheet account among the securities (section 1.28 of form 6111): other securities
    FOREIGN_SECURITIES_CLEARING: 7290,
  };

type Mode = 'existing' | 'new';

type Props = {
  taxCategoryKey: SecuritiesTaxCategoryKey;
  /**
   * The charge whose ledger asked for the category. Its ledger is not regenerated here: the ledger
   * section shows what the new setting changes, and the user regenerates it from there. Omitted
   * when no ledger is waiting on it (a report asked).
   */
  chargeId?: string;
  /** The trigger button's text; `Set <label>` by default. */
  triggerLabel?: string;
  /** The tab the dialog opens on; choosing an existing tax category by default. */
  defaultMode?: Mode;
  onDone?: () => void;
};

/**
 * Sets one of the tenant's securities tax categories, from a ledger error or a report issue: pick
 * an existing tax category, or create one under the securities sort code. The choice is stored for
 * every future securities ledger. No ledger is regenerated: the asking charge's ledger section,
 * refetched by `onDone`, shows the change, and the user regenerates it.
 */
export function SecuritiesTaxCategoryDialog({
  taxCategoryKey,
  chargeId,
  triggerLabel,
  defaultMode = 'existing',
  onDone,
}: Props): ReactElement {
  const label = SECURITIES_TAX_CATEGORY_DISPLAY_LABELS[taxCategoryKey];
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          {triggerLabel ?? t('Set {label}', { label })}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg" onClick={event => event.stopPropagation()}>
        <DialogHeader>
          <DialogTitle>{label}</DialogTitle>
          <DialogDescription>
            {chargeId
              ? t(
                  'The tax category securities ledgers book "{label}" to. It is saved for all future securities charges; regenerate this charge\'s ledger to apply it.',
                  { label },
                )
              : t(
                  'The tax category securities ledgers book "{label}" to. It is saved for all future securities charges.',
                  { label },
                )}
          </DialogDescription>
        </DialogHeader>
        {/* mounted only while open, so a closed button queries nothing and reopening starts fresh */}
        <SecuritiesTaxCategoryForm
          taxCategoryKey={taxCategoryKey}
          defaultMode={defaultMode}
          onSaved={() => {
            setOpen(false);
            onDone?.();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function SecuritiesTaxCategoryForm({
  taxCategoryKey,
  defaultMode,
  onSaved,
}: Omit<Props, 'onDone' | 'triggerLabel' | 'defaultMode' | 'chargeId'> & {
  defaultMode: Mode;
  onSaved: () => void;
}): ReactElement {
  const label = SECURITIES_TAX_CATEGORY_LABELS[taxCategoryKey];
  const [mode, setMode] = useState<Mode>(defaultMode);
  const [selectedTaxCategoryId, setSelectedTaxCategoryId] = useState<string | null>(null);
  const [rememberSortCode, setRememberSortCode] = useState(true);
  const [fetchingSortCodes, setFetchingSortCodes] = useState(false);
  // kept once created, so retrying after a failed save does not create a second one
  const [createdTaxCategoryId, setCreatedTaxCategoryId] = useState<string | null>(null);

  const { userContext } = useContext(UserContext);
  const { selectableTaxCategories, fetching: fetchingTaxCategories } = useGetTaxCategories();
  const [{ data }] = useSectionQuery<SecuritiesTaxCategoryDialogQuery>(
    securitiesTaxCategoryDialogQuery,
    {},
  );
  const storedSortCode = data?.adminContext.securitiesContext.sortCode?.key ?? null;

  const { insertTaxCategory, fetching: inserting } = useInsertTaxCategory();
  const { updateSecuritiesContext, fetching: saving } = useUpdateSecuritiesContext();
  const busy = inserting || saving;

  const formManager = useForm<InsertTaxCategoryInput>({
    defaultValues: {
      name: label,
      irsCode: SECURITIES_TAX_CATEGORY_DEFAULT_IRS_CODES[taxCategoryKey],
    },
  });
  const { handleSubmit, setValue, getFieldState, control } = formManager;
  const sortCode = useWatch({ control, name: 'sortCode' });

  // prefill the stored securities sort code, unless the user already picked one
  useEffect(() => {
    if (storedSortCode != null && !getFieldState('sortCode').isDirty) {
      setValue('sortCode', storedSortCode);
    }
  }, [storedSortCode, getFieldState, setValue]);

  const showRememberSortCode = sortCode != null && Number(sortCode) !== storedSortCode;

  async function assign(taxCategoryId: string, newSortCode?: number) {
    const saved = await updateSecuritiesContext({
      input: {
        taxCategories: [{ key: taxCategoryKey, taxCategoryId }],
        ...(newSortCode == null ? {} : { sortCode: newSortCode }),
      },
    });
    // stay open on failure, so the user can retry; the hook already reported the error
    if (!saved) {
      return;
    }
    onSaved();
  }

  const onCreate = handleSubmit(async fields => {
    const parsedSortCode = fields.sortCode == null ? undefined : Number(fields.sortCode);
    let taxCategoryId = createdTaxCategoryId;
    if (!taxCategoryId) {
      const created = await insertTaxCategory({
        fields: { ...fields, sortCode: parsedSortCode },
      });
      if (!created?.id) {
        return;
      }
      taxCategoryId = created.id;
      setCreatedTaxCategoryId(taxCategoryId);
    }
    await assign(
      taxCategoryId,
      rememberSortCode && showRememberSortCode ? parsedSortCode : undefined,
    );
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
            disabled={!selectedTaxCategoryId || busy}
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
              ownerId={userContext?.context.adminBusinessId}
            />
            {showRememberSortCode && (
              <div className="flex items-center gap-2">
                <Checkbox
                  id={`remember-securities-sort-code-${taxCategoryKey}`}
                  checked={rememberSortCode}
                  onCheckedChange={checked => setRememberSortCode(checked === true)}
                />
                <Label htmlFor={`remember-securities-sort-code-${taxCategoryKey}`}>
                  {t('Use this sort code for future securities tax categories')}
                </Label>
              </div>
            )}
            <DialogFooter>
              <Button type="submit" disabled={busy || fetchingSortCodes}>
                {createdTaxCategoryId ? t('Retry saving') : t('Create and save')}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </TabsContent>
    </Tabs>
  );
}
