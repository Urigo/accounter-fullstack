import { useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { useForm, type Control, type FieldValues, type Path } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { ComboBox, TaxCategorySelect } from '@/components/common/index.js';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog.js';
import { Badge } from '@/components/ui/badge.js';
import { Button } from '@/components/ui/button.js';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog.js';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form.js';
import { Input } from '@/components/ui/input.js';
import { ProviderKey } from '@/gql/schema-types.js';
import { useDeleteProviderCredentials } from '@/hooks/use-delete-provider-credentials.js';
import { useGetBusinesses } from '@/hooks/use-get-businesses.js';
import type { ProviderCredentialStatus } from '@/hooks/use-provider-credentials.js';
import { useSetDeelCredentials } from '@/hooks/use-set-deel-credentials.js';
import { useSetProviderBusiness } from '@/hooks/use-set-provider-business.js';
import { useSetProviderTaxCategories } from '@/hooks/use-set-provider-tax-categories.js';
import { numericDateLocale, t } from '../../../i18n/index.js';

type StatusEntry = ProviderCredentialStatus;
type CurrentBusiness = StatusEntry['business'];
type CurrentTaxCategory = StatusEntry['prepaidCreditsTaxCategory'];

const bookkeepingFormSchema = z.object({
  prepaidCreditsTaxCategoryId: z.string().nullable(),
  feesTaxCategoryId: z.string().nullable(),
});

type BookkeepingFormValues = z.infer<typeof bookkeepingFormSchema>;

const businessFormSchema = z.object({
  businessId: z.string().min(1, t('Required')),
});

type BusinessFormValues = z.infer<typeof businessFormSchema>;

// connecting doesn't require the business: a workspace may not have its Deel business yet, and can
// set it afterwards with "Set business"
const connectFormSchema = businessFormSchema.extend({
  apiToken: z.string().min(1, t('Required')),
  businessId: z.string().optional(),
});

type ConnectFormValues = z.infer<typeof connectFormSchema>;

/**
 * The Deel business picker shared by both dialogs. It loads the workspace's businesses itself, so
 * the list is only fetched while a dialog is open (dialog content unmounts when closed).
 */
function DeelBusinessField<T extends FieldValues>({
  control,
  name,
  currentBusiness,
}: {
  control: Control<T>;
  name: Path<T>;
  currentBusiness?: CurrentBusiness;
}): ReactElement {
  const { selectableBusinesses, fetching } = useGetBusinesses();

  // keep the current business selectable (and labelled) while the list loads, or if it's missing
  const options = useMemo(() => {
    if (!currentBusiness || selectableBusinesses.some(b => b.value === currentBusiness.id)) {
      return selectableBusinesses;
    }
    return [{ value: currentBusiness.id, label: currentBusiness.name }, ...selectableBusinesses];
  }, [currentBusiness, selectableBusinesses]);

  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{t('Deel business')}</FormLabel>
          <FormControl>
            <ComboBox
              {...field}
              value={field.value ?? null}
              data={options}
              disabled={fetching && options.length === 0}
              onChange={value => field.onChange(value ?? undefined)}
              placeholder={t('Select the Deel business')}
              formPart
            />
          </FormControl>
          <FormDescription>
            {t(
              'The business that issues the Deel invoices in your books. Deel documents are recorded against it.',
            )}
          </FormDescription>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

function DeelBusinessDialog({
  currentBusiness,
  onSuccess,
}: {
  currentBusiness: CurrentBusiness;
  onSuccess: () => void;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const { fetching, setProviderBusiness } = useSetProviderBusiness();

  const form = useForm<BusinessFormValues>({
    resolver: zodResolver(businessFormSchema),
    defaultValues: { businessId: currentBusiness?.id ?? '' },
  });

  async function onSubmit(values: BusinessFormValues) {
    const result = await setProviderBusiness({
      provider: ProviderKey.Deel,
      businessId: values.businessId,
    });
    if (result) {
      setOpen(false);
      onSuccess();
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={isOpen => {
        setOpen(isOpen);
        if (!isOpen) form.reset({ businessId: currentBusiness?.id ?? '' });
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          {currentBusiness ? t('Change business') : t('Set business')}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Deel business')}</DialogTitle>
          <DialogDescription>
            {t('Choose the business that represents Deel in your books.')}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <DeelBusinessField
              control={form.control}
              name="businessId"
              currentBusiness={currentBusiness}
            />
            <DialogFooter>
              <Button type="submit" disabled={fetching}>
                {fetching ? t('Saving…') : t('Save')}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

/** A tax category picker of the bookkeeping dialog; clearing it stops that booking */
function TaxCategoryField({
  control,
  name,
  label,
  description,
  currentTaxCategory,
}: {
  control: Control<BookkeepingFormValues>;
  name: keyof BookkeepingFormValues;
  label: string;
  description: string;
  currentTaxCategory: CurrentTaxCategory;
}): ReactElement {
  // keep the current category selectable (and labelled) while the list loads, or if it's missing
  const knownTaxCategories = useMemo(() => [currentTaxCategory], [currentTaxCategory]);

  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <TaxCategorySelect
              {...field}
              value={field.value ?? null}
              knownTaxCategories={knownTaxCategories}
              onChange={value => field.onChange(value ?? null)}
              placeholder={t('Not booked')}
              clearable
              clearLabel={t("Don't book")}
              formPart
            />
          </FormControl>
          <FormDescription>{description}</FormDescription>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

/**
 * The tax categories the Deel sync books credits to. The tax categories are loaded only while the
 * dialog is open (dialog content unmounts when closed).
 */
function DeelBookkeepingForm({
  status,
  onSaved,
}: {
  status: StatusEntry;
  onSaved: () => void;
}): ReactElement {
  const { fetching, setProviderTaxCategories } = useSetProviderTaxCategories();

  const form = useForm<BookkeepingFormValues>({
    resolver: zodResolver(bookkeepingFormSchema),
    defaultValues: {
      prepaidCreditsTaxCategoryId: status.prepaidCreditsTaxCategoryId ?? null,
      feesTaxCategoryId: status.feesTaxCategoryId ?? null,
    },
  });

  async function onSubmit(values: BookkeepingFormValues) {
    const result = await setProviderTaxCategories({
      provider: ProviderKey.Deel,
      taxCategories: {
        prepaidCreditsTaxCategoryId: values.prepaidCreditsTaxCategoryId,
        feesTaxCategoryId: values.feesTaxCategoryId,
      },
    });
    if (result) {
      onSaved();
    }
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        <TaxCategoryField
          control={form.control}
          name="prepaidCreditsTaxCategoryId"
          label={t('Prepaid credits')}
          description={t(
            'The asset account prepaid and Deel-granted credits are held in. A paid credits purchase is moved to it from the fees, and the credits a payment used are booked from it.',
          )}
          currentTaxCategory={status.prepaidCreditsTaxCategory}
        />
        <TaxCategoryField
          control={form.control}
          name="feesTaxCategoryId"
          label={t('Deel fees')}
          description={t(
            "The account of Deel's fees. A credits purchase is booked to it as a fee paid in advance, and the credits used on invoices net of them are booked back to it.",
          )}
          currentTaxCategory={status.feesTaxCategory}
        />
        <DialogFooter>
          <Button type="submit" disabled={fetching}>
            {fetching ? t('Saving…') : t('Save')}
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}

function DeelBookkeepingDialog({
  status,
  onSuccess,
}: {
  status: StatusEntry;
  onSuccess: () => void;
}): ReactElement {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">{t('Bookkeeping accounts')}</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Deel bookkeeping accounts')}</DialogTitle>
          <DialogDescription>
            {t(
              'The Deel sync books the credits of the invoices and payments it records for the first time to these accounts. Credits without an account are not booked: book them by hand.',
            )}
          </DialogDescription>
        </DialogHeader>
        {/* the form mounts with the dialog, so it opens on the saved values */}
        <DeelBookkeepingForm
          status={status}
          onSaved={() => {
            setOpen(false);
            onSuccess();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

export function DeelCard({
  status,
  onSuccess,
}: {
  status?: StatusEntry;
  onSuccess: () => void;
}): ReactElement {
  const [connectOpen, setConnectOpen] = useState(false);

  const { fetching: settingCredentials, setCredentials } = useSetDeelCredentials();
  const { fetching: deletingCredentials, deleteCredentials } = useDeleteProviderCredentials();

  const form = useForm<ConnectFormValues>({
    resolver: zodResolver(connectFormSchema),
    defaultValues: { apiToken: '', businessId: undefined },
  });

  async function onSubmit({ apiToken, businessId }: ConnectFormValues) {
    const result = await setCredentials({ apiToken, businessId: businessId || undefined });
    if (result) {
      setConnectOpen(false);
      form.reset();
      onSuccess();
    }
  }

  async function handleDisconnect() {
    const result = await deleteCredentials({ provider: ProviderKey.Deel });
    if (result) {
      onSuccess();
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Deel</CardTitle>
        <CardDescription>{t('Payment processing and payroll integration')}</CardDescription>
      </CardHeader>
      <CardContent>
        {status ? (
          <div className="flex flex-col gap-2">
            <Badge className="w-fit bg-green-600 text-white hover:bg-green-600">
              {t('Connected')}
            </Badge>
            <p className="text-sm text-gray-500">
              {t('Since {date}', {
                date: new Date(status.configuredAt).toLocaleDateString(numericDateLocale),
              })}
            </p>
            {status.business ? (
              <p className="text-sm text-gray-500">
                {t('Deel business: {name}', { name: status.business.name })}
              </p>
            ) : (
              <Badge className="w-fit bg-amber-500 text-white hover:bg-amber-500">
                {t('Deel business not set')}
              </Badge>
            )}
            <p className="text-sm text-gray-500">
              {t('Prepaid credits: {name}', {
                name: status.prepaidCreditsTaxCategory?.name ?? t('not booked'),
              })}
            </p>
            <p className="text-sm text-gray-500">
              {t('Deel fees: {name}', { name: status.feesTaxCategory?.name ?? t('not booked') })}
            </p>
          </div>
        ) : (
          <p className="text-sm text-gray-500">{t('Not connected')}</p>
        )}
      </CardContent>
      <CardFooter className="flex gap-2">
        {status ? (
          <DeelBusinessDialog currentBusiness={status.business} onSuccess={onSuccess} />
        ) : null}
        {status ? <DeelBookkeepingDialog status={status} onSuccess={onSuccess} /> : null}
        {status ? (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" disabled={deletingCredentials}>
                {t('Disconnect')}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t('Disconnect Deel?')}</AlertDialogTitle>
                <AlertDialogDescription>
                  {t('Are you sure you want to disconnect Deel? You can reconnect at any time.')}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
                <AlertDialogAction onClick={handleDisconnect} disabled={deletingCredentials}>
                  {t('Disconnect')}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        ) : (
          <Dialog
            open={connectOpen}
            onOpenChange={open => {
              setConnectOpen(open);
              if (!open) form.reset();
            }}
          >
            <DialogTrigger asChild>
              <Button>{t('Connect')}</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{t('Connect Deel')}</DialogTitle>
                <DialogDescription>
                  {t(
                    'Enter your Deel API token and choose the business that represents Deel in your books.',
                  )}
                </DialogDescription>
              </DialogHeader>
              <Form {...form}>
                <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                  <FormField
                    control={form.control}
                    name="apiToken"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('API Token')}</FormLabel>
                        <FormControl>
                          <Input type="password" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <DeelBusinessField control={form.control} name="businessId" />
                  <DialogFooter>
                    <Button type="submit" disabled={settingCredentials}>
                      {settingCredentials ? 'Saving…' : 'Save'}
                    </Button>
                  </DialogFooter>
                </form>
              </Form>
            </DialogContent>
          </Dialog>
        )}
      </CardFooter>
    </Card>
  );
}
