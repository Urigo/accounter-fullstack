---
'@accounter/server': patch
'@accounter/client': patch
---

The uniform pension file of a month can be sent to the funds:

- The owner enters the approval number and the managing company number of each fund on the page of
  the pension and training funds (`updateFundRegistration`), which until now could only be set in
  the database. A fund without them gets no file.
- The file states the transfer that paid the fund: the date and bank reference entered under
  "Generate files", or those of the transfer on the salary charge. It used to say every deposit was
  paid by MASAV on the 15th, under a reference that is not the bank's. An employer without MASAV
  codes now reports a bank transfer.
- The files of one month have different numbers and names, and the time in them is Israel's.
- "Generate files" is offered as soon as a run is approved, when the salaries and the funds are paid,
  and not only once it is finalized. Calculating a run again removes the files made from its earlier
  payslips.
- A pension file that cannot be produced says which details to fill in, and where, instead of naming
  the fields of the file.
