'use client';

import { useEffect, useRef, useState, type JSX } from 'react';
import { Plus } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from 'urql';
import { Button } from '@/components/ui/button.js';
import {
  AdminFinancialAccountsSectionDocument,
  Currency,
  PrivateOrBusinessType,
  type AdminFinancialAccountsSectionQuery,
} from '@/gql/graphql.js';
import { ADD_CURRENCY_PARAM, EDIT_ACCOUNT_PARAM } from '@/router/routes.js';
import { FinancialAccountCard } from '../../financial-accounts/financial-account-card.js';
import {
  ModifyFinancialAccountModal,
  type ModifyFinancialAccountModalRef,
} from '../../financial-accounts/modify-financial-account-dialog.js';
import type { FinancialAccount } from '../../financial-accounts/types.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query AdminFinancialAccountsSection($adminId: UUID!) {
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
    }
  }
`;

function convertFinancialAccountDataToFormValues(
  account: AdminFinancialAccountsSectionQuery['financialAccountsByOwner'][number],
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
  };
}

interface Props {
  adminId: string;
}

export function FinancialAccountsSection({ adminId }: Props): JSX.Element {
  const [accounts, setAccounts] = useState<FinancialAccount[]>([]);

  const [{ data, fetching }, refetch] = useQuery({
    query: AdminFinancialAccountsSectionDocument,
    variables: {
      adminId,
    },
  });

  useEffect(() => {
    if (data?.financialAccountsByOwner) {
      setAccounts(
        data.financialAccountsByOwner?.map(convertFinancialAccountDataToFormValues) ?? [],
      );
    }
  }, [data]);

  const modalRef = useRef<ModifyFinancialAccountModalRef>(null);

  // A link to an account (see `ROUTES.BUSINESSES.EDIT_FINANCIAL_ACCOUNT`) opens its dialog once
  // the accounts are in, then drops the params so a reload or going back does not reopen it.
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedAccountId = searchParams.get(EDIT_ACCOUNT_PARAM);
  const requestedCurrency = searchParams.get(ADD_CURRENCY_PARAM);
  useEffect(() => {
    if (!requestedAccountId || !data?.financialAccountsByOwner) return;
    const account = data.financialAccountsByOwner.find(
      candidate => candidate.id === requestedAccountId,
    );
    if (account) {
      const addCurrency = Object.values(Currency).find(currency => currency === requestedCurrency);
      modalRef.current?.open(convertFinancialAccountDataToFormValues(account), { addCurrency });
    }
    setSearchParams(
      current => {
        const next = new URLSearchParams(current);
        next.delete(EDIT_ACCOUNT_PARAM);
        next.delete(ADD_CURRENCY_PARAM);
        return next;
      },
      { replace: true },
    );
  }, [data, requestedAccountId, requestedCurrency, setSearchParams]);

  const handleOpenModal = (account?: FinancialAccount): void => {
    modalRef.current?.open(account);
  };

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

      <ModifyFinancialAccountModal ownerId={adminId} ref={modalRef} onDone={() => refetch()} />
    </div>
  );
}
