---
'@accounter/server': minor
'@accounter/client': minor
---

The year-end trial balance shows the opening and closing balance of each account in its foreign
currencies: a line for each currency under the account on screen, and two columns for each currency
at the end of the CSV. On the API they are `openingBalance` and `closingBalance` of
`foreignCurrenciesSum`, set together with the local ones (`includeOpeningBalances` with `fromDate`).
Profit and loss accounts open at zero, and the retained earnings of earlier years and the income
transfer stay in the local currency only. Amounts in the local currency are unchanged.
