import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  CircleSlash,
  LinkIcon,
  Mail,
  MapPin,
  Phone,
  Settings,
  Unlink,
} from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import type { ClientIntegrationsInput } from '@/gql/schema-types.js';
import { useUpdateClient } from '@/hooks/use-update-client.js';
import { t } from '../../../i18n/index.js';
import type { IntegrationsSection_business$key } from '../../../relay/__generated__/IntegrationsSection_business.graphql.js';
import type { IntegrationsSectionGreenInvoiceQuery } from '../../../relay/__generated__/IntegrationsSectionGreenInvoiceQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '../../ui/accordion.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../ui/dialog.js';
import { Input } from '../../ui/input.js';
import { Label } from '../../ui/label.js';

const businessFragment = graphql`
  fragment IntegrationsSection_business on LtdFinancialEntity {
    id
    clientInfo {
      id
      integrations {
        id
        greenInvoiceInfo {
          businessId
          greenInvoiceId
        }
        hiveId
        linearId
        slackChannelKey
        notionId
        workflowyUrl
      }
    }
  }
`;

const integrationsSectionGreenInvoiceQuery = graphql`
  query IntegrationsSectionGreenInvoiceQuery($clientId: UUID!) {
    greenInvoiceClient(clientId: $clientId) {
      businessId
      greenInvoiceId
      country {
        id
        name
      }
      emails
      name
      phone
      taxId
      address
      city
      zip
      fax
      mobile
    }
  }
`;

const generalIntegrations: Array<{
  id: keyof ClientIntegrationsInput;
  name: string;
  description: string;
  keyType?: string;
  url: string;
  color?: string;
}> = [
  {
    id: 'linearId',
    name: 'Linear',
    description: t('Issue tracking and project management'),
    url: 'https://linear.app/the-guild/customer/[ID]',
    color: 'indigo-500',
  },
  {
    id: 'slackChannelKey',
    name: 'Slack',
    description: t('Team communication and notifications'),
    keyType: t('Channel Key'),
    url: 'https://guild-oss.slack.com/archives/[ID]',
  },
  {
    id: 'notionId',
    name: 'Notion',
    description: t('Documentation and knowledge management'),
    url: 'https://www.notion.so/theguildoss/[ID]',
  },
  {
    id: 'workflowyUrl',
    name: 'Workflowy',
    keyType: t('URL'),
    description: t('Task management and note taking'),
    url: '[ID]',
  },
];

interface Props {
  business: IntegrationsSection_business$key;
  refetchBusiness?: () => Promise<void>;
}

export function IntegrationsSection({ business: businessKey, refetchBusiness }: Props) {
  const [openSections, setOpenSections] = useState<string[]>([]);
  const business = useFragment(businessFragment, businessKey);
  const integrations = business?.clientInfo?.integrations;
  const { updateClient } = useUpdateClient();

  const [{ data: greenInvoiceData, fetching: fetchingGreenInvoice }, fetchGreenInvoiceClient] =
    useSectionQuery<IntegrationsSectionGreenInvoiceQuery>(
      integrationsSectionGreenInvoiceQuery,
      {
        clientId: business?.id ?? '',
      },
      {
        pause:
          !integrations?.greenInvoiceInfo ||
          !business?.id ||
          !openSections.includes('green-invoice'),
      },
    );
  const greenInvoiceClient = greenInvoiceData?.greenInvoiceClient;
  const hiveClient = integrations?.hiveId;

  const updateIdByAttribute = useCallback(
    async (
      id: string,
      attribute: keyof Pick<
        ClientIntegrationsInput,
        'hiveId' | 'greenInvoiceId' | 'linearId' | 'slackChannelKey' | 'notionId' | 'workflowyUrl'
      >,
    ) => {
      if (!business?.id) return;

      const integrations: ClientIntegrationsInput = {};
      integrations[attribute] = id;
      const updated = await updateClient({
        businessId: business?.id,
        fields: { integrations },
      });
      if (updated) {
        await refetchBusiness?.();
      }
    },
    [business?.id, updateClient, refetchBusiness],
  );

  useEffect(() => {
    if (
      integrations?.greenInvoiceInfo?.greenInvoiceId &&
      business?.id &&
      openSections.includes('green-invoice')
    ) {
      fetchGreenInvoiceClient();
    }
  }, [
    integrations?.greenInvoiceInfo?.greenInvoiceId,
    business?.id,
    fetchGreenInvoiceClient,
    openSections,
  ]);

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>{t('Integrations')}</CardTitle>
            <CardDescription>{t('Connected external services and providers')}</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        <Accordion
          type="multiple"
          value={openSections}
          onValueChange={setOpenSections}
          className="space-y-4"
        >
          {/* Green Invoice Integration */}
          {
            <AccordionItem
              value="green-invoice"
              className="rounded-lg border-2 border-green-600/20 bg-green-600/5"
            >
              <div className="px-4 py-3 bg-green-600/10 rounded-t-lg">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3 flex-1">
                    <div className="h-10 w-10 rounded-lg bg-green-600 flex items-center justify-center text-white font-bold">
                      GI
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <h3 className="font-semibold text-lg">Green Invoice</h3>
                        <CheckCircle2 className="h-5 w-5 text-green-600" />
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {t('Israeli invoicing system integration')}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <UpdateIntegrationConfigDialog
                      id={
                        business?.clientInfo?.integrations.greenInvoiceInfo?.greenInvoiceId ??
                        undefined
                      }
                      provider="Green Invoice"
                      updateClient={async newId => updateIdByAttribute(newId, 'greenInvoiceId')}
                    />
                    {business?.clientInfo?.integrations.greenInvoiceInfo?.greenInvoiceId && (
                      <AccordionTrigger className="p-2" />
                    )}
                  </div>
                </div>
              </div>

              <AccordionContent>
                {fetchingGreenInvoice ? (
                  <div className="p-6 space-y-6">
                    {/* Business Information Skeleton */}
                    <div className="space-y-4">
                      <Skeleton className="h-4 w-40" />
                      <div className="grid gap-4 md:grid-cols-2">
                        <div className="space-y-2">
                          <Skeleton className="h-3 w-24" />
                          <Skeleton className="h-4 w-full" />
                        </div>
                        <div className="space-y-2">
                          <Skeleton className="h-3 w-24" />
                          <Skeleton className="h-4 w-full" />
                        </div>
                        <div className="space-y-2">
                          <Skeleton className="h-3 w-24" />
                          <Skeleton className="h-4 w-full" />
                        </div>
                        <div className="space-y-2">
                          <Skeleton className="h-3 w-24" />
                          <Skeleton className="h-4 w-full" />
                        </div>
                      </div>
                    </div>

                    {/* Contact Information Skeleton */}
                    <div className="space-y-4">
                      <Skeleton className="h-4 w-40" />
                      <div className="grid gap-4 md:grid-cols-2">
                        <div className="space-y-2">
                          <Skeleton className="h-3 w-32" />
                          <Skeleton className="h-6 w-full" />
                        </div>
                        <div className="space-y-2">
                          <Skeleton className="h-3 w-24" />
                          <Skeleton className="h-4 w-full" />
                        </div>
                        <div className="space-y-2">
                          <Skeleton className="h-3 w-24" />
                          <Skeleton className="h-4 w-full" />
                        </div>
                        <div className="space-y-2">
                          <Skeleton className="h-3 w-24" />
                          <Skeleton className="h-4 w-full" />
                        </div>
                      </div>
                    </div>

                    {/* Address Information Skeleton */}
                    <div className="space-y-4">
                      <Skeleton className="h-4 w-40" />
                      <div className="grid gap-4 md:grid-cols-3">
                        <div className="space-y-2 md:col-span-2">
                          <Skeleton className="h-3 w-24" />
                          <Skeleton className="h-4 w-full" />
                        </div>
                        <div className="space-y-2">
                          <Skeleton className="h-3 w-24" />
                          <Skeleton className="h-4 w-full" />
                        </div>
                        <div className="space-y-2">
                          <Skeleton className="h-3 w-24" />
                          <Skeleton className="h-4 w-full" />
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  greenInvoiceClient && (
                    <div className="p-6 space-y-6">
                      {/* Business Information */}
                      <div className="space-y-4">
                        <h4 className="font-semibold text-sm text-muted-foreground uppercase tracking-wide">
                          {t('Business Information')}
                        </h4>
                        <div className="grid gap-4 md:grid-cols-2">
                          <div className="space-y-1">
                            <span className="text-sm font-medium text-muted-foreground">
                              {t('Integration ID')}
                            </span>
                            <p className="text-sm font-mono">
                              {business?.clientInfo?.integrations.greenInvoiceInfo?.greenInvoiceId}
                            </p>
                          </div>
                          <div className="space-y-1">
                            <span className="text-sm font-medium text-muted-foreground">
                              {t('Business Name')}
                            </span>
                            <p className="text-sm">{greenInvoiceClient.name}</p>
                          </div>
                          <div className="space-y-1">
                            <span className="text-sm font-medium text-muted-foreground">
                              {t('Country')}
                            </span>
                            <p className="text-sm">{greenInvoiceClient.country?.name}</p>
                          </div>
                          <div className="space-y-1">
                            <span className="text-sm font-medium text-muted-foreground">
                              {t('Tax ID')}
                            </span>
                            <p className="text-sm font-mono">{greenInvoiceClient.taxId}</p>
                          </div>
                        </div>
                      </div>

                      {/* Contact Information */}
                      <div className="space-y-4">
                        <h4 className="font-semibold text-sm text-muted-foreground uppercase tracking-wide">
                          {t('Contact Information')}
                        </h4>
                        <div className="grid gap-4 md:grid-cols-2">
                          <div className="space-y-1">
                            <span className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                              <Mail className="h-3.5 w-3.5" />
                              {t('Email Addresses')}
                            </span>
                            <div className="flex flex-wrap gap-2">
                              {greenInvoiceClient.emails?.map((email, index) => (
                                <span key={index} className="text-sm px-2 py-1 bg-muted rounded">
                                  {email}
                                </span>
                              ))}
                            </div>
                          </div>
                          <div className="space-y-1">
                            <span className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                              <Phone className="h-3.5 w-3.5" />
                              {t('Phone')}
                            </span>
                            <p className="text-sm font-mono">{greenInvoiceClient.phone}</p>
                          </div>
                          <div className="space-y-1">
                            <span className="text-sm font-medium text-muted-foreground">
                              {t('Mobile')}
                            </span>
                            <p className="text-sm font-mono">{greenInvoiceClient.mobile}</p>
                          </div>
                          <div className="space-y-1">
                            <span className="text-sm font-medium text-muted-foreground">
                              {t('Fax')}
                            </span>
                            <p className="text-sm font-mono">{greenInvoiceClient.fax}</p>
                          </div>
                        </div>
                      </div>

                      {/* Address Information */}
                      <div className="space-y-4">
                        <h4 className="font-semibold text-sm text-muted-foreground uppercase tracking-wide flex items-center gap-2">
                          <MapPin className="h-3.5 w-3.5" />
                          {t('Address')}
                        </h4>
                        <div className="grid gap-4 md:grid-cols-3">
                          <div className="space-y-1 md:col-span-2">
                            <span className="text-sm font-medium text-muted-foreground">
                              {t('Street Address')}
                            </span>
                            <p className="text-sm">{greenInvoiceClient.address}</p>
                          </div>
                          <div className="space-y-1">
                            <span className="text-sm font-medium text-muted-foreground">
                              {t('City')}
                            </span>
                            <p className="text-sm">{greenInvoiceClient.city}</p>
                          </div>
                          <div className="space-y-1">
                            <span className="text-sm font-medium text-muted-foreground">
                              {t('Zip Code')}
                            </span>
                            <p className="text-sm font-mono">{greenInvoiceClient.zip}</p>
                          </div>
                        </div>
                      </div>
                    </div>
                  )
                )}
              </AccordionContent>
            </AccordionItem>
          }

          {/* Hive / Retool Integration */}
          <AccordionItem
            key="hiveId"
            value="hiveId"
            className="rounded-lg border-2 border-green-900/20 bg-green-900/5"
          >
            <div className="px-4 py-3 bg-green-900/10 rounded-t-lg">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3 flex-1">
                  {hiveClient ? (
                    <Link
                      to="https://the-guild.dev/graphql/hive"
                      target="_blank"
                      rel="noreferrer"
                      onClick={event => event.stopPropagation()}
                      className="inline-flex items-center font-semibold"
                    >
                      <div className="h-10 w-10 rounded-lg bg-green-900 flex items-center justify-center text-white font-bold">
                        <img
                          src="/icons/logos/hive.svg"
                          alt="Hive logo"
                          className="size-8 object-cover"
                        />
                      </div>
                    </Link>
                  ) : (
                    <div className="h-10 w-10 rounded-lg bg-green-900 flex items-center justify-center text-white font-bold">
                      <Unlink />
                    </div>
                  )}
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="font-semibold text-lg">Hive</h3>
                      {hiveClient ? (
                        <CheckCircle2 className="h-5 w-5 text-green-600" />
                      ) : (
                        <CircleSlash className="h-5 w-5 text-red-600" />
                      )}
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {t(
                        'Schema registry, analytics, metrics and gateway for GraphQL federation and other GraphQL APIs',
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <UpdateIntegrationConfigDialog
                    id={integrations?.hiveId ?? undefined}
                    provider="Hive"
                    updateClient={async newId => updateIdByAttribute(newId, 'hiveId')}
                  />
                </div>
                {hiveClient && <AccordionTrigger className="p-2" />}
              </div>
            </div>

            <AccordionContent>
              {hiveClient && (
                <div className="flex flex-col gap-4 px-4 pb-4 pt-2 border-t">
                  <div className="text-sm">
                    <Link
                      to="https://the-guild.dev/graphql/hive"
                      target="_blank"
                      rel="noreferrer"
                      onClick={event => event.stopPropagation()}
                      className="inline-flex items-center font-semibold gap-2"
                    >
                      <img
                        src="/icons/logos/hive.svg"
                        alt="Hive logo"
                        className="size-8 object-cover"
                      />
                      Hive
                    </Link>
                  </div>
                  <div className="text-sm">
                    <Link
                      to={`https://graphcdn.retool.com/apps/f6c244bc-b7ce-11ef-a86c-0b05f221c5b4/Hive/Hive%20Admin/explore_organization?id=${integrations.hiveId}`}
                      target="_blank"
                      rel="noreferrer"
                      onClick={event => event.stopPropagation()}
                      className="inline-flex items-center font-semibold gap-2"
                    >
                      <img
                        src="/icons/logos/retool.svg"
                        alt="Retool logo"
                        className="size-8 object-cover"
                      />
                      Retool
                    </Link>
                  </div>
                </div>
              )}
            </AccordionContent>
          </AccordionItem>

          {generalIntegrations.map(integration => (
            <AccordionItem
              key={integration.id}
              value={integration.id}
              className="rounded-lg border-2 border-gray-500/20 bg-gray-500/5"
            >
              <div className="px-4 py-3 bg-gray-500/10 rounded-t-lg">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3 flex-1">
                    {integrations?.[integration.id as keyof typeof integrations] ? (
                      <Link
                        to={integration.url.replace(
                          '[ID]',
                          (integrations?.[integration.id as keyof typeof integrations] as string) ??
                            '',
                        )}
                        target="_blank"
                        rel="noreferrer"
                        onClick={event => event.stopPropagation()}
                        className="inline-flex items-center font-semibold"
                      >
                        <div className="h-10 w-10 rounded-lg bg-gray-500 flex items-center justify-center text-white font-bold">
                          <LinkIcon />
                        </div>
                      </Link>
                    ) : (
                      <div className="h-10 w-10 rounded-lg bg-gray-500 flex items-center justify-center text-white font-bold">
                        <Unlink />
                      </div>
                    )}
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <h3 className="font-semibold text-lg">{integration.name}</h3>
                        {integrations?.[integration.id as keyof typeof integrations] == null ? (
                          <CircleSlash className="h-5 w-5 text-red-600" />
                        ) : (
                          <CheckCircle2 className="h-5 w-5 text-green-600" />
                        )}
                      </div>
                      <p className="text-sm text-muted-foreground">{integration.description}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <UpdateIntegrationConfigDialog
                      id={
                        business?.clientInfo?.integrations[
                          integration.id as keyof typeof integrations
                        ] ?? undefined
                      }
                      provider={integration.name}
                      keyType={integration.keyType}
                      updateClient={async newId => updateIdByAttribute(newId, integration.id)}
                    />
                    {/* <AccordionTrigger className="p-2" /> */}
                  </div>
                </div>
              </div>

              {/* <AccordionContent>
                <div className="px-4 pb-4 pt-2 border-t">
                  <div className="text-sm">
                    <Link
                      to={integration.url.replace(
                        '[ID]',
                        (integrations?.[integration.id as keyof typeof integrations] as string) ??
                          '',
                      )}
                      target="_blank"
                      rel="noreferrer"
                      onClick={event => event.stopPropagation()}
                      className="inline-flex items-center font-semibold"
                    >
                      <LinkIcon className="h-4 w-4 me-2" />
                    </Link>
                  </div>
                </div>
              </AccordionContent> */}
            </AccordionItem>
          ))}
        </Accordion>
      </CardContent>
    </Card>
  );
}

interface updateIntegrationProps {
  id?: string;
  provider: string;
  keyType?: string;
  updateClient: (newId: string) => Promise<void>;
}

function UpdateIntegrationConfigDialog({
  id,
  provider,
  keyType,
  updateClient,
}: updateIntegrationProps) {
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [updatedId, setUpdatedId] = useState(id);

  const handleSaveConfig = useCallback(async () => {
    await updateClient(updatedId!);

    setIsConfigOpen(false);
  }, [updatedId, updateClient]);

  return (
    <Dialog open={isConfigOpen} onOpenChange={setIsConfigOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" onClick={e => e.stopPropagation()}>
          <Settings className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent onClick={e => e.stopPropagation()}>
        <DialogHeader>
          <DialogTitle>{t('Configure {provider}', { provider })}</DialogTitle>
          <DialogDescription>
            {t('Update your {provider} integration settings', { provider })}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <Label htmlFor="id">
              {t('{provider} {key}', { provider, key: keyType ?? t('ID') })}
            </Label>
            <Input
              id="id"
              value={updatedId}
              onChange={e => setUpdatedId(e.target.value)}
              placeholder={t('Enter {provider} {key}', { provider, key: keyType ?? t('ID') })}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setIsConfigOpen(false)}>
            {t('Cancel')}
          </Button>
          <Button onClick={handleSaveConfig} disabled={!updatedId}>
            {t('Save Changes')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
