'use client';

import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { Plus } from 'lucide-react';
import { graphql } from 'react-relay';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button.js';
import { FinancialAccountType, PrivateOrBusinessType } from '@/gql/graphql.js';
import type { FinancialAccountSectionQuery } from '../../../relay/__generated__/FinancialAccountSectionQuery.graphql.js';
import { prefetchSectionQuery, useSectionQuery } from '../../../relay/section-query.js';
import {
  parseAccountPrefill,
  parseEditAccountLink,
  withoutAccountPrefill,
} from '../../financial-accounts/account-prefill-params.js';
import { FinancialAccountCard } from '../../financial-accounts/financial-account-card.js';
import {
  ModifyFinancialAccountModal,
  type ModifyFinancialAccountModalRef,
} from '../../financial-accounts/modify-financial-account-dialog.js';
import type { FinancialAccount } from '../../financial-accounts/types.js';

const financialAccountSectionQuery = graphql`
  query FinancialAccountSectionQuery($adminId: UUID!) {
    financialAccountsByOwner(ownerId: $adminId) {
      id
      __typename
      name
      number
      type
      privateOrBusiness
      accountTaxCategories {
        id
        currency
        taxCategory {
          id
          name
        }
        nonTradableTaxCategory {
          id
          name
        }
      }
      ... on BankFinancialAccount {
        bankNumber
        branchNumber
        iban
        swiftCode
        extendedBankNumber
        partyPreferredIndication
        partyAccountInvolvementCode
        accountDealDate
        accountUpdateDate
        metegDoarNet
        kodHarshaatPeilut
        accountClosingReasonCode
        accountAgreementOpeningDate
        serviceAuthorizationDesc
        branchTypeCode
        mymailEntitlementSwitch
        productLabel
      }
      ... on CardFinancialAccount {
        settlementAccount {
          id
        }
        suggestedSettlementAccount {
          id
          name
          number
        }
        suggestedSettlementAccountLinksCount
      }
    }
  }
`;

function convertFinancialAccountDataToFormValues(
  account: FinancialAccountSectionQuery['response']['financialAccountsByOwner'][number],
): FinancialAccount {
  return {
    id: account.id,
    name: account.name,
    number: account.number,
    isBusiness: account.privateOrBusiness === PrivateOrBusinessType.Business,
    type: account.type,
    currencies: account.accountTaxCategories.map(cat => ({
      currency: cat.currency,
      taxCategory: { id: cat.taxCategory.id, name: cat.taxCategory.name },
      nonTradableTaxCategory: cat.nonTradableTaxCategory
        ? { id: cat.nonTradableTaxCategory.id, name: cat.nonTradableTaxCategory.name }
        : null,
    })),
    // Bank-specific fields
    ...(account.__typename === 'BankFinancialAccount'
      ? {
          bankNumber: account.bankNumber,
          branchNumber: account.branchNumber,
          iban: account.iban ?? undefined,
          swiftCode: account.swiftCode ?? undefined,
          extendedBankNumber: account.extendedBankNumber ?? undefined,
          partyPreferredIndication: account.partyPreferredIndication ?? undefined,
          partyAccountInvolvementCode: account.partyAccountInvolvementCode ?? undefined,
          accountDealDate: account.accountDealDate ?? undefined,
          accountUpdateDate: account.accountUpdateDate ?? undefined,
          metegDoarNet: account.metegDoarNet ?? undefined,
          kodHarshaatPeilut: account.kodHarshaatPeilut ?? undefined,
          accountClosingReasonCode: account.accountClosingReasonCode ?? undefined,
          accountAgreementOpeningDate: account.accountAgreementOpeningDate ?? undefined,
          serviceAuthorizationDesc: account.serviceAuthorizationDesc ?? undefined,
          branchTypeCode: account.branchTypeCode ?? undefined,
          mymailEntitlementSwitch: account.mymailEntitlementSwitch ?? undefined,
          productLabel: account.productLabel ?? undefined,
        }
      : {}),
    ...(account.__typename === 'CardFinancialAccount'
      ? {
          settlementAccountId: account.settlementAccount?.id ?? null,
          suggestedSettlementAccount: account.suggestedSettlementAccount
            ? {
                id: account.suggestedSettlementAccount.id,
                name: account.suggestedSettlementAccount.name,
                number: account.suggestedSettlementAccount.number,
                linksCount: account.suggestedSettlementAccountLinksCount ?? 0,
              }
            : null,
        }
      : {}),
  };
}

interface Props {
  adminId: string;
}

/** Fetches the owner's financial accounts before the tab opens (see `prefetchSectionQuery`). */
export function prefetchFinancialAccountsSection(adminId: string): Promise<void> | null {
  return prefetchSectionQuery<FinancialAccountSectionQuery>(financialAccountSectionQuery, {
    adminId,
  });
}

export function FinancialAccountsSection({ adminId }: Props): JSX.Element {
  const [accounts, setAccounts] = useState<FinancialAccount[]>([]);

  const [{ data, fetching }, refetch] = useSectionQuery<FinancialAccountSectionQuery>(
    financialAccountSectionQuery,
    {
      adminId,
    },
  );

  useEffect(() => {
    if (data?.financialAccountsByOwner) {
      setAccounts(
        data.financialAccountsByOwner?.map(convertFinancialAccountDataToFormValues) ?? [],
      );
    }
  }, [data]);

  const modalRef = useRef<ModifyFinancialAccountModalRef>(null);

  // the bank accounts a card of this owner can be debited from
  const bankAccounts = useMemo(
    () =>
      accounts
        .filter(account => account.type === FinancialAccountType.BankAccount)
        .map(({ id, name, number }) => ({ id, name, number })),
    [accounts],
  );

  const handleOpenModal = (account?: FinancialAccount): void => {
    modalRef.current?.open(account);
  };

  // A link with `newAccount=1` (the scraper app sends one for an account it found that isn't set
  // up yet) opens the "New Account" dialog filled in. A link with `editAccount=<id>` (a ledger
  // missing a currency's tax category sends one) opens that account's dialog once the accounts are
  // in, with a row for each currency it lacks. The params are then dropped from the URL, so a
  // reload or going back doesn't open it again. Nothing is saved until the user submits.
  const [searchParams, setSearchParams] = useSearchParams();
  const ownerAccounts = data?.financialAccountsByOwner;
  useEffect(() => {
    const prefill = parseAccountPrefill(searchParams);
    if (prefill) {
      modalRef.current?.open(undefined, prefill);
    } else {
      const editLink = parseEditAccountLink(searchParams);
      if (!editLink) return;
      if (!ownerAccounts) return; // wait for the accounts, keeping the link
      const account = ownerAccounts.find(candidate => candidate.id === editLink.accountId);
      if (account) {
        modalRef.current?.open(convertFinancialAccountDataToFormValues(account), editLink.prefill);
      }
    }
    setSearchParams(current => withoutAccountPrefill(current), { replace: true });
  }, [searchParams, setSearchParams, ownerAccounts]);

  // const handleDeleteAccount = (id: string): void => {
  //   const confirmDelete = window.confirm('Delete this account? This action cannot be undone.');
  //   if (!confirmDelete) return;
  //   setAccounts(prev => prev.filter(acc => acc.id !== id));
  // };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Financial Accounts</h2>
          <p className="text-sm text-muted-foreground">
            Manage bank accounts, credit cards, and crypto wallets
          </p>
        </div>
        <Button onClick={() => handleOpenModal()} aria-label="Create new financial account">
          <Plus className="h-4 w-4 mr-2" aria-hidden="true" />
          New Account
        </Button>
      </div>

      {fetching ? (
        <p>Loading...</p>
      ) : (
        <div className="grid gap-4">
          {accounts.length === 0 && (
            <p className="text-sm text-muted-foreground">No financial accounts added yet.</p>
          )}
          {accounts.map(account => (
            <FinancialAccountCard
              key={account.id}
              account={account}
              // handleDeleteAccount={handleDeleteAccount}
              handleOpenModal={handleOpenModal}
            />
          ))}
        </div>
      )}

      <ModifyFinancialAccountModal
        ownerId={adminId}
        bankAccounts={bankAccounts}
        ref={modalRef}
        onDone={() => refetch()}
      />
    </div>
  );
}
