---
'@accounter/server': minor
---

Form 973 Part C and benefited intangible assets. New `benefited_intangible_assets` table (tenant
RLS): the patents, software, plant breeder's rights and other know-how a business holds under a
technology regime, with the years they are benefited, an optional product group and the opening
R&D balances Part D will use. The tax-incentives module exposes them as
`AdminBusiness.benefitedIntangibleAssets` and the `insertBenefitedIntangibleAsset`,
`updateBenefitedIntangibleAsset` and `deleteBenefitedIntangibleAsset` mutations (agent-enabled;
delete is marked destructive). `Report973.partC` returns the four Part C boxes, with a description
built from the assets active in the tax year, and the assets themselves. Part C is crossed out for a
preferred enterprise and gets three warnings for a technology enterprise: `973.partC.noAsset`,
`973.partC.multipleAssets` (more than one active asset that is not under one product group, labels
compared trimmed and without regard to case) and `973.partC.developmentNotStarted`. An asset load
failure is reported as the warning `973.assets.unavailable` instead of failing the report. The
opening R&D balance is per asset: the pre-books R&D of that asset alone.
