import { graphql } from 'react-relay';
import type {
  NetSuiteExpenseMappingInput,
  NetSuiteGroupCompanyInput,
  NetSuiteSettingsInput,
} from '../gql/schema-types.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseNetsuiteSettingsImportEmployeesMutation } from '../relay/__generated__/UseNetsuiteSettingsImportEmployeesMutation.graphql.js';
import type { UseNetsuiteSettingsLinkEmployeeMutation } from '../relay/__generated__/UseNetsuiteSettingsLinkEmployeeMutation.graphql.js';
import type { UseNetsuiteSettingsRefreshListsMutation } from '../relay/__generated__/UseNetsuiteSettingsRefreshListsMutation.graphql.js';
import type { UseNetsuiteSettingsSaveGroupCompanyMutation } from '../relay/__generated__/UseNetsuiteSettingsSaveGroupCompanyMutation.graphql.js';
import type { UseNetsuiteSettingsSaveMappingMutation } from '../relay/__generated__/UseNetsuiteSettingsSaveMappingMutation.graphql.js';
import type { UseNetsuiteSettingsSaveMutation } from '../relay/__generated__/UseNetsuiteSettingsSaveMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

/** How the business works with its NetSuite account. */

const refreshListsMutation: MutationNode<UseNetsuiteSettingsRefreshListsMutation> = graphql`
  mutation UseNetsuiteSettingsRefreshListsMutation {
    refreshNetSuiteLists {
      id
      listsRefreshedAt
    }
  }
`;

/** Reads the accounts, categories, tax codes and employees to choose from. */
export function useRefreshNetSuiteLists(): {
  fetching: boolean;
  refreshNetSuiteLists: () => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: refreshListsMutation,
    notificationId: 'refreshNetSuiteLists',
    loadingMessage: t('Reading the lists of NetSuite'),
    errorMessage: t('Could not read the lists of NetSuite'),
    select: () => true,
    successToast: { description: t('The lists of NetSuite are up to date') },
  });
  return { fetching, refreshNetSuiteLists: async () => (await execute({})) ?? false };
}

const saveMutation: MutationNode<UseNetsuiteSettingsSaveMutation> = graphql`
  mutation UseNetsuiteSettingsSaveMutation($input: NetSuiteSettingsInput!) {
    saveNetSuiteSettings(input: $input) {
      id
    }
  }
`;

export function useSaveNetSuiteSettings(): {
  fetching: boolean;
  saveNetSuiteSettings: (input: NetSuiteSettingsInput) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: saveMutation,
    notificationId: 'saveNetSuiteSettings',
    loadingMessage: t('Saving the settings'),
    errorMessage: t('Could not save the settings'),
    select: () => true,
    successToast: { description: t('The settings were saved') },
  });
  return { fetching, saveNetSuiteSettings: async input => (await execute({ input })) ?? false };
}

const saveMappingMutation: MutationNode<UseNetsuiteSettingsSaveMappingMutation> = graphql`
  mutation UseNetsuiteSettingsSaveMappingMutation($mappings: [NetSuiteExpenseMappingInput!]!) {
    saveNetSuiteExpenseMappings(mappings: $mappings) {
      id
    }
  }
`;

export function useSaveNetSuiteExpenseMapping(): {
  fetching: boolean;
  saveNetSuiteExpenseMapping: (mapping: NetSuiteExpenseMappingInput) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: saveMappingMutation,
    notificationId: 'saveNetSuiteExpenseMapping',
    loadingMessage: t('Saving the type'),
    errorMessage: t('Could not save the type'),
    select: () => true,
    successToast: { description: t('The type was saved') },
  });
  return {
    fetching,
    saveNetSuiteExpenseMapping: async mapping => (await execute({ mappings: [mapping] })) ?? false,
  };
}

const saveGroupCompanyMutation: MutationNode<UseNetsuiteSettingsSaveGroupCompanyMutation> = graphql`
  mutation UseNetsuiteSettingsSaveGroupCompanyMutation($input: NetSuiteGroupCompanyInput!) {
    saveNetSuiteGroupCompany(input: $input) {
      id
    }
  }
`;

export function useSaveNetSuiteGroupCompany(): {
  fetching: boolean;
  saveNetSuiteGroupCompany: (input: NetSuiteGroupCompanyInput) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: saveGroupCompanyMutation,
    notificationId: 'saveNetSuiteGroupCompany',
    loadingMessage: t('Saving the company'),
    errorMessage: t('Could not save the company'),
    select: () => true,
    successToast: { description: t('The company was saved') },
  });
  return { fetching, saveNetSuiteGroupCompany: async input => (await execute({ input })) ?? false };
}

const importEmployeesMutation: MutationNode<UseNetsuiteSettingsImportEmployeesMutation> = graphql`
  mutation UseNetsuiteSettingsImportEmployeesMutation($netSuiteEmployeeIds: [ID!]!) {
    importNetSuiteEmployees(netSuiteEmployeeIds: $netSuiteEmployeeIds) {
      id
      employee {
        id
        name
      }
    }
  }
`;

export function useImportNetSuiteEmployees(): {
  fetching: boolean;
  importNetSuiteEmployees: (netSuiteEmployeeIds: readonly string[]) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: importEmployeesMutation,
    notificationId: 'importNetSuiteEmployees',
    loadingMessage: t('Bringing the employees'),
    errorMessage: t('Could not bring the employees'),
    select: data => data.importNetSuiteEmployees,
    successToast: employees => ({
      description:
        employees.length === 1
          ? t('1 employee is linked')
          : t('{count} employees are linked', { count: employees.length }),
    }),
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
  });
  return {
    fetching,
    importNetSuiteEmployees: async netSuiteEmployeeIds =>
      !!(await execute({ netSuiteEmployeeIds })),
  };
}

const linkEmployeeMutation: MutationNode<UseNetsuiteSettingsLinkEmployeeMutation> = graphql`
  mutation UseNetsuiteSettingsLinkEmployeeMutation($netSuiteEmployeeId: ID!, $employeeId: UUID) {
    linkNetSuiteEmployee(netSuiteEmployeeId: $netSuiteEmployeeId, employeeId: $employeeId) {
      id
      name
      employee {
        id
        name
      }
    }
  }
`;

export function useLinkNetSuiteEmployee(): {
  fetching: boolean;
  linkNetSuiteEmployee: (variables: {
    netSuiteEmployeeId: string;
    employeeId: string | null;
  }) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: linkEmployeeMutation,
    notificationId: variables => `linkNetSuiteEmployee-${variables.netSuiteEmployeeId}`,
    loadingMessage: t('Saving the link'),
    errorMessage: t('Could not save the link'),
    select: data => data.linkNetSuiteEmployee,
    successToast: ({ name, employee }) => ({
      description: employee
        ? t('{netSuiteName} in NetSuite is {name}', { netSuiteName: name, name: employee.name })
        : t('{netSuiteName} is no longer linked', { netSuiteName: name }),
    }),
  });
  return { fetching, linkNetSuiteEmployee: async variables => !!(await execute(variables)) };
}
