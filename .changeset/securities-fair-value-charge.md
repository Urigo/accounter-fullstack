---
'@accounter/server': minor
'@accounter/client': minor
---

Add a year-end securities fair value financial charge. Marketable securities held on 31/12 are
measured at their 31/12 price per unit, entered by hand on the security's page
(`upsertSecurityPrice` / `deleteSecurityPrice`, `SecurityBusiness.prices`), against the FIFO cost
of the units held. The difference is booked per security to a fair value adjustment and an
unrealized gain or loss, at the 31/12 exchange rate, and every entry is reversed on 1/1 of the next
year, so the annual reports show fair value while sales, exchange revaluation and later years keep
working from cost. Long-Term Investments stay at cost. Three new securities tax categories configure
it (`FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT`, `_GAIN`, `_LOSS`). The charge is generated with
`generateSecuritiesFairValueCharge` and from the annual audit's financial charges step, where it is
required once the adjustment category is set. The unrealized gain or loss is taken out of taxable
income (tax report `securitiesFairValue`, SHAAM 6111 lines 190/200).

A Securities Year-End Prices screen (`/securities/year-end-prices?year=`) lists every Marketable
security held on 31/12 with its units, FIFO cost and price, and saves the prices of the year at once
(`securitiesYearEndPrices`, `setSecuritiesYearEndPrices`). When the charge lacks prices, its ledger
validation reports them (`LedgerValidation.missingSecurityPrices`) and the charge errors link to the
screen for that year.
