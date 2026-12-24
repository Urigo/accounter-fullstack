import { graphql } from 'relay-runtime';

// The only place the screen reads `Report973`: `buildForm973View` reads these fragments, and they are
// all that changes with the server's schema. It is no component, so they are `@inline`
// (`readInlineData`).
export const cellFragment = graphql`
  fragment Report973_cell on Report973Cell @inline {
    id
    cellId
    label
    kind
    options
    unit
    numberValue
    textValue
    source
    computedNumberValue
    computedTextValue
  }
`;

export const partsBcdFragment = graphql`
  fragment Report973_partsBcd on Report973 @inline {
    id
    owner {
      id
    }
    partB {
      id
      columns {
        id
        column
        label
        year
      }
      rows {
        id
        row
        label
        formColumns
        cellIds
      }
      cells {
        ...Report973_cell
      }
      eligibility {
        id
        status
        eligibleBy
        tests {
          id
          test
          status
          detail
        }
      }
    }
    partC {
      id
      cells {
        ...Report973_cell
      }
      activeAssets {
        id
        kind
        description
        fromYear
        toYear
        productGroup
      }
    }
    partD {
      id
      crossedCellIds
      nexusRatio
      qualifyingRd
      totalRd
      startDate
      cells {
        ...Report973_cell
      }
      classification {
        id
        counterpartyId
        counterpartyName
        taxCategoryId
        taxCategoryName
        sortCode
        amount
        row
        location
        qualifying
        source
        overrideYear
        chargeIds
      }
    }
  }
`;

export const reportFragment = graphql`
  fragment Report973_report on Report973 @inline {
    id
    year
    version
    ...Report973_partsBcd
    applicableParts {
      id
      part
      status
    }
    partFRows {
      id
      row
      status
      allowedColumns
      formColumns
    }
    partA {
      ...Report973_cell
    }
    partE {
      id
      effectiveBaselineSourceYear
      rows {
        id
        row
        label
      }
      cells {
        ...Report973_cell
      }
    }
    partF {
      id
      totals {
        id
        column
        label
      }
      cells {
        ...Report973_cell
      }
    }
    declaration {
      ...Report973_cell
    }
  }
`;
