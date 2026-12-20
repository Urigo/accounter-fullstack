import {
  ClearBusinessDevelopmentAreaDocument,
  DeleteTaxRulingConditionDocument,
  InsertTaxRulingConditionDocument,
  SetBusinessDevelopmentAreaDocument,
  UpdateTaxRulingConditionDocument,
} from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation InsertTaxRulingCondition(
    $ownerId: UUID
    $regimeId: UUID!
    $input: TaxRulingConditionInput!
  ) {
    insertTaxRulingCondition(ownerId: $ownerId, regimeId: $regimeId, input: $input) {
      id
    }
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation UpdateTaxRulingCondition($ownerId: UUID, $id: UUID!, $input: TaxRulingConditionInput!) {
    updateTaxRulingCondition(ownerId: $ownerId, id: $id, input: $input) {
      id
    }
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation DeleteTaxRulingCondition($ownerId: UUID, $id: UUID!) {
    deleteTaxRulingCondition(ownerId: $ownerId, id: $id)
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation SetBusinessDevelopmentArea(
    $ownerId: UUID
    $businessId: UUID!
    $area: DevelopmentArea!
    $note: String!
  ) {
    setBusinessDevelopmentArea(
      ownerId: $ownerId
      businessId: $businessId
      area: $area
      note: $note
    ) {
      id
    }
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation ClearBusinessDevelopmentArea($ownerId: UUID, $businessId: UUID!) {
    clearBusinessDevelopmentArea(ownerId: $ownerId, businessId: $businessId)
  }
`;

const message = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message : fallback;

export const useInsertTaxRulingCondition = () => {
  const { fetching, execute } = useApiMutation({
    document: InsertTaxRulingConditionDocument,
    notificationId: 'insertTaxRulingCondition',
    loadingMessage: 'Adding tax ruling condition',
    errorMessage: 'Error adding the tax ruling condition',
    errorDescription: error => message(error, 'Error adding the tax ruling condition'),
    // a repeat with identical variables would add the same condition twice
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    select: data => data.insertTaxRulingCondition,
    successToast: { description: 'Tax ruling condition was added' },
  });
  return { fetching, insertTaxRulingCondition: execute };
};

export const useUpdateTaxRulingCondition = () => {
  const { fetching, execute } = useApiMutation({
    document: UpdateTaxRulingConditionDocument,
    notificationId: 'updateTaxRulingCondition',
    loadingMessage: 'Updating tax ruling condition',
    errorMessage: 'Error updating the tax ruling condition',
    errorDescription: error => message(error, 'Error updating the tax ruling condition'),
    select: data => data.updateTaxRulingCondition,
    successToast: { description: 'Tax ruling condition was updated' },
  });
  return { fetching, updateTaxRulingCondition: execute };
};

export const useDeleteTaxRulingCondition = () => {
  const { fetching, execute } = useApiMutation({
    document: DeleteTaxRulingConditionDocument,
    notificationId: 'deleteTaxRulingCondition',
    loadingMessage: 'Deleting tax ruling condition',
    errorMessage: 'Error deleting the tax ruling condition',
    errorDescription: error => message(error, 'Error deleting the tax ruling condition'),
    select: data => data.deleteTaxRulingCondition,
    successToast: { description: 'Tax ruling condition was deleted' },
  });
  return { fetching, deleteTaxRulingCondition: execute };
};

export const useSetBusinessDevelopmentArea = () => {
  const { fetching, execute } = useApiMutation({
    document: SetBusinessDevelopmentAreaDocument,
    notificationId: 'setBusinessDevelopmentArea',
    loadingMessage: 'Setting the development area',
    errorMessage: 'Error setting the development area',
    errorDescription: error => message(error, 'Error setting the development area'),
    select: data => data.setBusinessDevelopmentArea,
    successToast: { description: 'Development area was set' },
  });
  return { fetching, setBusinessDevelopmentArea: execute };
};

export const useClearBusinessDevelopmentArea = () => {
  const { fetching, execute } = useApiMutation({
    document: ClearBusinessDevelopmentAreaDocument,
    notificationId: 'clearBusinessDevelopmentArea',
    loadingMessage: 'Clearing the development area',
    errorMessage: 'Error clearing the development area',
    errorDescription: error => message(error, 'Error clearing the development area'),
    select: data => data.clearBusinessDevelopmentArea,
    successToast: { description: 'Development area is derived from the city again' },
  });
  return { fetching, clearBusinessDevelopmentArea: execute };
};
