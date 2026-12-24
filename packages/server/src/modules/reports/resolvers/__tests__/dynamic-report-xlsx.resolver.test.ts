import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { ScopeProvider } from '../../../auth/providers/scope.provider.js';
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import { LedgerProvider } from '../../../ledger/providers/ledger.provider.js';
import { SortCodesProvider } from '../../../sort-codes/providers/sort-codes.provider.js';
import { readWorkbook } from '../../helpers/__tests__/read-workbook.js';
import type { DynamicReportNodeType } from '../../helpers/dynamic-report.helper.js';
import { DynamicReportProvider } from '../../providers/dynamic-report.provider.js';
import { reportXlsxResolvers } from '../report-xlsx.resolver.js';

const ACTIVE = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';
const CURRENCIES: Record<string, string> = { [ACTIVE]: 'ILS', [OTHER]: 'USD' };

const TEMPLATE: DynamicReportNodeType[] = [
  {
    id: 'assets',
    parent: 'report',
    text: 'Assets',
    droppable: true,
    data: { nodeType: 'synthetic-branch', isOpen: true },
  },
  {
    id: 'bank',
    parent: 'assets',
    text: 'Bank',
    droppable: false,
    data: { nodeType: 'financial-entity', isOpen: false },
  },
];

/** The request's business is ACTIVE; the caller also has `otherRole` in OTHER, when it is given. */
function setup(otherRole?: string) {
  const ledgerOwners: unknown[] = [];
  const templateOwners: string[] = [];
  const adminContext = {
    getVerifiedAdminContext: async () => ({ ownerId: ACTIVE, defaultLocalCurrency: 'ILS' }),
    adminContextByOwnerIdLoader: {
      load: async (id: string) => ({ ownerId: id, defaultLocalCurrency: CURRENCIES[id] }),
    },
  } as unknown as AdminContextProvider;
  const authContext = {
    getAuthContext: async () => ({
      tenant: { businessId: ACTIVE },
      memberships: [
        { businessId: ACTIVE, roleId: 'business_owner' },
        ...(otherRole ? [{ businessId: OTHER, roleId: otherRole }] : []),
      ],
    }),
  } as unknown as AuthContextProvider;

  const providers = new Map<unknown, unknown>([
    [AdminContextProvider, adminContext],
    [AuthContextProvider, authContext],
    [ScopeProvider, new ScopeProvider(authContext, adminContext)],
    [
      DynamicReportProvider,
      {
        getTemplate: async ({ name, ownerId }: { name: string; ownerId: string }) => {
          templateOwners.push(ownerId);
          return { name, owner_id: ownerId, template: JSON.stringify(TEMPLATE) };
        },
      },
    ],
    [
      LedgerProvider,
      {
        getLedgerRecordsByEntities: async ({ ownerIds }: { ownerIds: string[] }) => {
          ledgerOwners.push(ownerIds);
          return [
            {
              id: 'record-1',
              currency: 'EUR',
              invoice_date: '2024-05-01',
              debit_entity1: 'bank',
              debit_local_amount1: '110.00',
              debit_foreign_amount1: '100.00',
              credit_entity1: 'client',
              credit_local_amount1: '110.00',
              credit_foreign_amount1: '100.00',
            },
          ];
        },
      },
    ],
    [
      FinancialEntitiesProvider,
      {
        getAllFinancialEntities: async () => [
          { id: 'bank', name: 'Bank' },
          { id: 'client', name: 'Client' },
        ],
        getFinancialEntityByIdLoader: { loadMany: async () => [] },
      },
    ],
    [SortCodesProvider, { getSortCodesByOwnerIdLoader: { load: async () => [] } }],
  ]);
  const injector = { get: (token: unknown) => providers.get(token) } as unknown as Injector;
  const resolver = reportXlsxResolvers.Query!.dynamicReportXlsx as unknown as (
    parent: unknown,
    args: { name: string; fromDate: string; toDate: string; ownerId?: string },
    context: { injector: Injector },
  ) => Promise<{ encodedContent: string }>;

  return {
    ledgerOwners,
    templateOwners,
    download: async (ownerId?: string) => {
      const file = await resolver(
        {},
        { name: 'Balance', fromDate: '2024-01-01', toDate: '2024-12-31', ownerId },
        { injector },
      );
      return readWorkbook(Buffer.from(file.encodedContent, 'base64'));
    },
  };
}

/** The amount column's heading with the total of the report's first heading. */
const amountOf = (workbook: Record<string, Record<string, unknown>[]>) =>
  Object.entries(workbook['Report'][0]).find(([heading]) => heading.startsWith('Amount'));

describe('dynamicReportXlsx', () => {
  it("sums the request's own business when no owner is given", async () => {
    const { download, ledgerOwners } = setup();

    expect(amountOf(await download())).toEqual(['Amount (ILS)', 110]);
    expect(ledgerOwners).toEqual([[ACTIVE]]);
  });

  it("names the currency of the business whose ledger it sums, not of the request's", async () => {
    const { download, ledgerOwners, templateOwners } = setup('accountant');

    expect(amountOf(await download(OTHER))).toEqual(['Amount (USD)', 110]);
    expect(ledgerOwners).toEqual([[OTHER]]);
    expect(templateOwners).toEqual([ACTIVE]);
  });

  it.each([
    ['whose role there may not see the reports', 'employee'],
    ['who is not a member there', undefined],
  ])("refuses another business's ledger to a caller %s", async (_, otherRole) => {
    const { download, ledgerOwners } = setup(otherRole);

    await expect(download(OTHER)).rejects.toMatchObject({ extensions: { code: 'FORBIDDEN' } });
    expect(ledgerOwners).toEqual([]);
  });
});
