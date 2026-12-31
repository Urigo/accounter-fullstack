# Blank official forms

Form 1214 as the Israel Tax Authority publishes it, unchanged, one PDF for each tax year. The code
draws the values on a copy.

| File            | Published at                                                                                                                                                                 |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `1214-2024.pdf` | [gov.il, 2024](https://www.gov.il/BlobFolder/service/reporting-and-payment-annual-tax-report-2024-companies/he/Service_Pages_Income_tax_annual-report-2024_itc1214-2024.pdf) |
| `1214-2025.pdf` | [gov.il, 2025](https://www.gov.il/BlobFolder/service/reporting-and-payment-annual-tax-report-2025-companies/he/Service_Pages_Income_tax_annual-report-2026_1214-2025.pdf)    |

The forms belong to the State of Israel and are not covered by this repository's license. See the
[terms of use of gov.il](https://www.gov.il/he/pages/gov_terms_of_use).

To add a tax year, add its address and SHA-256 to `src/official-form/templates.ts` and run
`yarn workspace @accounter/opcn1214-generator fetch-templates`, which downloads what is missing and
refuses a file with another checksum. Then measure its boxes in `src/official-form/boxes.ts`.
