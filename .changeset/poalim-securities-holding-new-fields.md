---
'@accounter/modern-poalim-scraper': patch
---

`getSecuritiesInfo` knows the eight fields Bank Hapoalim added to each holding
(`View.Account.AccountPosition.Balance[]`): `BaseRateChangePercentage`, `Rating`, `RatingVL`,
`SubAccountName`, `AveragePriceProfitLoss`, `AveragePriceProfitLossNis`,
`AveragePriceProfitLossPercentage` and `OnlinePercentage`, all nullable, `SubAccountName` a string
and the rest numbers. A response that carries them is valid again, where every holding used to
report them as unrecognized keys.
