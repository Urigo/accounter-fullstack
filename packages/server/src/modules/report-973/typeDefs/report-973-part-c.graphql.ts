import { gql } from 'graphql-modules';

export default gql`
  extend type Report973 {
    " Part C (the benefited intangible asset, field 18): four boxes, each a checkbox with a text. Built from the owner's benefited intangible assets active in the year. Only a technological enterprise (PTE or SPTE) files it: for any other company the part is crossed out (its status in applicableParts is NOT_APPLICABLE) and it has no cells and no assets "
    partC: Report973PartC!
  }

  " Part C: the benefited intangible asset the benefited income comes from "
  type Report973PartC {
    id: ID!
    " The four boxes in print order, a checkbox then its text each: patent (cellId C.f18.patent, C.f18.patent.description), software (C.f18.software, ...), plant breeders' right (C.f18.plantBreedersRight, ...) and other know-how (C.f18.otherKnowhow, ...). A box is ticked (☑) when an asset of its kind is active in the year, and its text lists those assets' descriptions; every cell can be overridden with updateReport973Profile. Empty when the part does not apply "
    cells: [Report973Cell!]!
    " The benefited intangible assets active in the year (from fromYear to toYear), the ones the boxes were built from. Part D works from them. Empty when the part does not apply "
    activeAssets: [BenefitedIntangibleAsset!]!
  }
`;
