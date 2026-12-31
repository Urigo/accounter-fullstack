# NetSuite

For a business that keeps its books in Oracle NetSuite. Employees and the people who approve their
expenses work in Accounter, and the books stay in NetSuite: nothing has to be entered twice.

A business that did not connect an account sees none of this, and nothing changes for it.

> This repository is public. Everything here is generic: no real companies, people or account ids.

## What goes where

| What                                          | Direction                            | Screen in Accounter                          |
| --------------------------------------------- | ------------------------------------ | -------------------------------------------- |
| Approved employee expenses                    | To NetSuite                          | Employee Expenses, or NetSuite > Expenses    |
| Expenses, trips and costs entered in NetSuite | From NetSuite                        | NetSuite > Expenses and Trips                |
| Trips (Travel Records of the Israeli add-on)  | Both ways                            | Business Trips                               |
| The part of a trip above the tax ceilings     | To NetSuite                          | NetSuite > Travel Report, or the trip's page |
| A trip that another company of the group pays | To NetSuite                          | NetSuite > Travel Report                     |
| Whether an employee was paid back             | Both ways                            | Employee Expenses, My Expenses               |
| Open bills and expenses, and paying them      | From NetSuite, and the payment back  | NetSuite > Pay Open Bills                    |
| What trips cost by the books                  | Read from NetSuite when it is opened | NetSuite > Travel Report                     |
| Lines of Israeli banks and credit cards       | To NetSuite's Match Bank Data page   | NetSuite > Bank Feed                         |

What Accounter makes in NetSuite has an external id that starts with `accounter-`. Sending something
again finds the record by that id and updates it, so nothing is ever there twice.

## Connect an account

You need an administrator of the NetSuite account, and the owner of the business in Accounter. A
sandbox is a separate account with an integration, a role and a certificate of its own.

### 1. Make a certificate

Accounter signs in with OAuth 2.0 client credentials: a certificate instead of a password. Make a
key pair on a computer of the business, for example:

```sh
openssl req -x509 -newkey rsa:4096 -sha256 -nodes -days 730 \
  -keyout accounter-netsuite-key.pem -out accounter-netsuite-cert.pem -subj "/CN=accounter"
```

NetSuite takes certificates of up to two years, so note the day it ends. The certificate goes to
NetSuite, the private key to Accounter, and neither goes into an email or a repository.

### 2. Make a role in NetSuite

Setup > Users/Roles > Manage Roles > New. Tick **Web Services Only Role**, and limit the role to the
subsidiaries whose expenses, bills and employees Accounter should see. Give it the
[permissions below](#permissions-of-the-role), and give the role to one employee record: records
that Accounter makes show that employee as their author.

### 3. Make an integration record

Setup > Integration > Manage Integrations > New. Under OAuth 2.0 tick **Client Credentials (Machine
to Machine) Grant** and the scope **REST Web Services**; untick everything else, token-based
authentication included. NetSuite shows the client ID once, when the record is saved. The client
secret is not needed.

### 4. Upload the certificate

Setup > Integration > OAuth 2.0 Client Credentials (M2M) Setup > Create New. Choose the employee,
the role and the integration, and upload the certificate. The row that appears has the **certificate
ID**.

### 5. Connect it in Accounter

The page of the business > Admin Config > NetSuite > Connect: the account ID (Setup > Company >
Company Information), the client ID, the certificate ID and the private key. **Test connection**
lists the subsidiaries the role sees. The key is stored encrypted and is never shown again.

### 6. Settle how it works

NetSuite > NetSuite Settings says what is still missing before the first expense can go out:

- **Lists.** Read the accounts, categories, tax codes and employees of NetSuite.
- **Subsidiary.** Whose books this business is. Only its records are read.
- **What an approved expense becomes**: an expense report of the employee, or a journal entry that
  credits the account that owes employees. Prefer an account of the type Accounts Payable, so that
  employees show in the aging.
- **Approval.** Whether what Accounter sends waits for approval in NetSuite, or goes straight into
  the books.
- **When it is due**, in which currency it is paid back, and what is added to the representative
  rate, if anything.
- **Where each type of expense goes**: a category or an account, and a tax code for trips and one
  for the office. Expenses abroad have no Israeli VAT to claim. A category or a tax code is offered
  only when NetSuite lets the subsidiary use it.
- **Employees.** Who each employee of NetSuite is in Accounter. People with the same email address,
  or the same name, are linked by themselves when only one person fits.
- **Foreign currency.** NetSuite takes a report in dollars or euros only from an employee who has
  that currency on their record, on the Human Resources tab under
  [Expense Report Currencies](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/subsect_1550605456.html).
  Paying everybody back in the currency of the subsidiary needs nothing there.
- **Forms.** The form of a record decides which fields NetSuite keeps, and it drops the others
  without saying so. Accounter uses the forms of the Israeli localization when the account has them
  (IL Expense Report, IL Journal Entry and IL Bill Payment); choose others if the business has its
  own.
- **Payments**: the bank account or clearing account to pay from, and the account that owes vendors.
  NetSuite pays only from accounts of the type Bank or Credit Card. A clearing account can have
  either type:
  [Oracle's guide to MASAV payments](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_162444859855.html)
  makes it a Credit Card account.
- **MASAV files**: the institution code (8 digits, IL EFT Subject in NetSuite), the sender code (5
  digits, IL EFT Institute) and the encoding of the file, which decides how Hebrew names are
  written. Start with the one the business chooses on NetSuite's Israeli EFT File Generator page:
  MASAV, unless its bank needs another.
- **Account of excess expenses**, where the part of a trip above the ceilings is moved to.
- **Charging trips to other companies of the group**, when the role sees more than one subsidiary.
  For each company, choose the account for what it owes you in your books, and the account for the
  same debt in its books. When the reports of the group are consolidated, those are accounts marked
  Eliminate Intercompany Transactions in NetSuite.

## Permissions of the role

To read, at the level View unless it says otherwise:

| Tab            | Permissions                                                                                                                                                                                        |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Transactions   | Expense Report, Bills, Pay Bills, Make Journal Entry, Find Transaction                                                                                                                             |
| Lists          | Employees, Employee Record, Vendors, Expense Categories, Accounts, Subsidiaries, Currency, Locations, Projects, Documents and Files, Custom Record Entries, Perform Search                         |
| Setup          | REST Web Services (Full), Log in using OAuth 2.0 Access Tokens (Full), Accounting Lists                                                                                                            |
| Reports        | SuiteAnalytics Workbook (Edit, its only level)                                                                                                                                                     |
| Custom records | Any record that a script of the account opens when a subsidiary is read. An add-on for budgets, for example, fails the reading of a subsidiary for a role that may not see the add-on's own record |

- Without **SuiteAnalytics Workbook** every list and query is refused with "Your current role does
  not have permission to perform this action".
- Reading one employee takes **Employee Record**, not only Employees.

To write, raise these to Edit: **Expense Report** or **Make Journal Entry** (whichever expenses are
sent as), **Make Journal Entry** for excess expenses and for charging another company, and **Pay
Bills** for payments. A Travel Record needs nothing when its access type is "No Permission
Required", and Edit otherwise. When a permission is missing, Accounter says which record the role
may not write.

To charge a trip to another company of the group, the role has to see the subsidiary of that company
as well (Subsidiary Restrictions on the role).

These are optional, all at the level View:

- **Tax Records** (on the Lists tab), for the list of tax codes. Without it Accounter offers only
  the codes that purchases already used.
- The custom record **Israeli WHT Certificates**, for paying vendors. Without it the tax to withhold
  goes by the vendor's withholding group alone, and the screen says so.
- **Enter Vendor Credits**, **Vendor Prepayment** and **Vendor Prepayment Application**
  (Transactions tab), for paying vendors. With them the screen says when a vendor owes money back: a
  bill credit or an advance that nobody set off yet. NetSuite does not say that they are missing.
- **Invoice** and **Sales Order** (Transactions tab) and **Customers** (Lists tab). With them the
  bank feed says which open invoice a payment from a customer seems to pay, or which order it may be
  an advance for. Which open bill a payment to a vendor pays needs nothing more.
- **Customers**, also for charging another company of the group on a receivable account. NetSuite
  wants the customer there that represents the company.

## Day to day

**Expenses.** The bookkeeper approves an expense in Accounter and sends it, alone or with others.
What one employee spent on one trip becomes one record with a line for each expense, and what they
spent in the office another, so the account that owes employees is not full of small amounts. The
trip becomes a Travel Record named as in Accounter, and each line carries it. When the record is
paid in NetSuite, the expense shows as paid back.

The record also says how many receipts with VAT it holds. NetSuite's detailed VAT file (PCN874)
counts a record as that many invoices, and as a single one when nothing says so. If the form of the
record lost the number, a warning under the record in NetSuite > Expenses and Trips says so.

**Bringing in what is already there.** NetSuite > Expenses and Trips > Bring expenses from NetSuite
takes a range of dates. Travel Records become trips, approved expense reports and journal entries
that owe an employee become approved expenses, and what the company paid for a trip becomes a cost
of the trip. What the company paid through an account or a card that Accounter follows is not
brought in again: its bank line is there already. Each line that was left out is listed with the
reason.

Bringing the same dates in again adds what is new and never counts anything twice. What the company
paid for a trip also follows its amount, date and supplier in NetSuite. The expenses of employees
stay as they were brought in, and nothing disappears from Accounter because it was deleted or voided
in NetSuite. Delete a cost of the company from the trip by hand, and take an expense of an employee
back with the bin beside its record in NetSuite > Expenses and Trips. The costs of a trip that
another company charged to you, and then to a third one instead, are deleted by hand as well. What
somebody already moved to the account of excess expenses is left out, so that it is not measured
against the ceilings a second time.

When several types of expense share one category, such as one for all that has to do with a car, the
memo of the line decides between them ("Small car, 3 days" is a rented car). If it lands in the
wrong place, move it to another category on the page of the trip: the category decides which tax
ceiling the cost counts against.

**Excess expenses.** Accounter works out what is above the tax ceilings for each traveller (see
[business trips](../employee-expenses/README.md#business-trips)). Book it in NetSuite makes one
journal entry for each, which moves that part from the expense accounts of the trip to the account
of excess expenses. It goes into the books that have the costs: yours, or those of the company the
traveller works for when only those have them. With such costs in the books of both, all of it goes
into yours. When the costs of the trip change later, the report says so, and sending again updates
the same entry, in the books it is in: NetSuite does not let an entry move to those of another
company. When another company of the group that works with Accounter has booked the same excess,
Accounter says so and does not book it a second time.

**Charging another company of the group.** One company often pays for an event that another one
bears, such as a conference for the employees of both. Charge another company, beside the trip in
the travel report, makes one journal entry between the two companies for each traveller. All that
NetSuite has on the trip leaves your books and goes to those of the other company, on the same
accounts, and the company then owes you the amount. Book the excess expenses first, so that they go
along on a line that says what it is; it does not matter if that entry still waits for approval in
NetSuite. When the costs change later the report says so, and charging again updates the same entry,
also when it is for a different company. The entry is not an invoice: whether the companies need one
is for their accountant to say.

**Travel report.** By trip, by event or by employee, every line of the books that carries a Travel
ID, with debit, credit and balance, the original amount, and the excess expenses beside them. An
event is what several people travelled for, such as a company retreat. NetSuite has a Travel Record
for each of them: those with the same comments and overlapping dates count as one event, and so do
the travellers of one trip in Accounter. The report also lists the costs that sit on accounts used
only for trips and that nobody gave a Travel ID. Download it as Excel.

**Paying.** NetSuite > Pay Open Bills lists what is owed to vendors and employees by a date. A
journal entry has no due date in NetSuite: one that Accounter sent is due on the day Accounter
knows, and any other on its own date. Choose what to pay and how much, check the tax to withhold,
and make a batch. The percent comes from the vendor's withholding certificate that is valid on the
payment date, and otherwise from their withholding group, as on NetSuite's own payment page; a
person can change it. A payee who owes money back, as a bill credit or an advance that nobody set
off yet, shows how much: set it off in NetSuite first, or pay less. An employee who already got the
money another way, such as with a salary, is not in a bank file: a batch that is paid another way
only tells NetSuite about it. Then:

1. Make the bank file: a MASAV file with one transfer for each payee, in shekels.
2. Upload it at the bank and sign it there.
3. Tell NetSuite it was paid. Each payee gets one bill payment against their bills, with the tax
   that was withheld, from the account you chose. Pay from a clearing account when the bank shows
   the file as one line.

The bank file is made only while NetSuite still owes what the batch pays; when somebody paid a part
of it in the meantime, cancel the batch and make a new one. What is on payment hold in NetSuite is
not in the list, and cannot be paid until somebody takes the hold off there.

A payment that NetSuite refuses stays in the batch with the reason, and so does one of more than is
still open there, because somebody paid or credited the bill in the meantime. Sending again sends
only what is missing. What cannot be sent any more, such as a bill that somebody paid in NetSuite in
the meantime, can be given up: the payments NetSuite has stay, and the rest shows up again as open.
When an answer of NetSuite got lost, that takes ten minutes, since the payment may still arrive
there. NetSuite can take ten seconds for one payment, and they go one after the other, so a long
batch goes in parts and the screen says how far it is; it can be closed and continued later. Bank
details come from the vendor's or employee's card in NetSuite; without them, or without a tax ID,
they cannot be in a MASAV file and the screen says so.

**Bank lines.** See [the bank feed](../../packages/netsuite-bank-feed/README.md): a plug-in that
reads new lines every day, also those that a card company reports weeks later, or a CSV file to
upload by hand. A person approves every match in NetSuite.

## When something is refused

| What it says                                                      | What to do                                                                                                                          |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| The NetSuite integration role may not write …                     | Raise the permission of that record to Edit                                                                                         |
| Your current role does not have permission to perform this action | Add SuiteAnalytics Workbook, or the permission of the record being read                                                             |
| Choose the NetSuite … in the NetSuite settings before sending …   | A type of expense, or an account, is not mapped yet                                                                                 |
| A record is marked as not taken, with NetSuite's own words        | Fix what it names, usually a closed period or a required field of the form, and send again                                          |
| This record has … receipts with VAT, but … counts 1               | Its form has no field for the number. Choose the Israeli form, and send the record again                                            |
| NetSuite does not pay this employee back in …                     | Add the currency to the employee's record, and send again                                                                           |
| NetSuite does not let Accounter see record … any more             | The role lost a permission or a subsidiary. Give it back; the expenses stay as they were                                            |
| The bank shows the names of a MASAV file garbled                  | Choose another file encoding in the NetSuite settings and make the file again. The amounts and accounts are the same in all of them |
| NetSuite did not answer                                           | Try again in a few minutes. What was sent is not sent twice                                                                         |
| … is on its way to NetSuite at this moment                        | Somebody else is sending it, or it was cut off in the middle. It is free again after ten minutes at most                            |
| This payment was voided in NetSuite …                             | It is not made again by itself. Give up the rest of the batch, and pay the bill in a new one                                        |
| This batch paid … and only … of it is still open in NetSuite      | Undo there what was paid or credited in the meantime and send again, or give up the rest and enter the payment there by hand        |
| Nothing is open for … in NetSuite any more                        | The same. A bill that somebody changed can also wait for approval again: approve it there, and send again                           |
| NetSuite has … on payment hold                                    | Take the hold off in NetSuite, and send again                                                                                       |
| … cannot use the account … in NetSuite                            | Add the company to the subsidiaries on the record of that account, and charge it again                                              |
| Accounter found no customer (or vendor) of … that represents …    | Add one to that company in NetSuite, with the other company in its Represents Subsidiary field, or choose another kind of account   |
| NetSuite has more than one journal entry of the same kind …       | Delete all but one of them in NetSuite, and send it again. Accounter keeps one entry for each traveller of a trip                   |
| The external ID of journal entry … was changed in NetSuite        | Put back the one that the message names, and send it again. Accounter knows its entries by it                                       |
| Nothing connects any more                                         | The certificate ended. Upload a new one, then Replace credentials                                                                   |

NetSuite limits how many requests an account answers at once. Accounter sends two at a time and
waits when it is told to, so a large import takes longer rather than failing.

## What it does not do

- Files of receipts stay in Accounter. Attaching them to a line takes a script inside NetSuite.
- MASAV files pay shekels. Other currencies are paid at the bank, and the batch can still tell
  NetSuite about them.
- Withholding certificates are read from NetSuite, not from the Tax Authority: one that nobody
  entered there does not count.
- One NetSuite account and one subsidiary for each business in Accounter. For several subsidiaries,
  make a business for each. An account without subsidiaries (not NetSuite OneWorld) was not tried.
- A traveller's trip is charged to another company whole, and only by the company whose books have
  the costs. For a share of it, enter the journal entry in NetSuite: with the Travel ID on its
  lines, the travel report counts it.

## For developers

- Server: `packages/server/src/modules/netsuite`; the client that signs in, waits its turn and
  retries is `modules/app-providers/netsuite`. Screens: `packages/client/src/components/netsuite`.
- Tables: `netsuite_settings`, `netsuite_records` (the lists as last read), `netsuite_links` (what
  in Accounter is which record there), `netsuite_expense_mappings`, `netsuite_expense_documents`,
  `netsuite_payment_batches` and `netsuite_bank_feed_reads` (what the bank feed plug-in of each
  NetSuite account has read). A record is stored before it is sent, so a failure in the middle
  leaves a trace and never a second record. While it is on its way (`sending_since`, and
  `posting_since` of a batch) nobody else may send, change or remove it.
- An answer can get lost after NetSuite has stored the record. So before anything is brought in,
  sent again or cancelled, `recoverDocuments` and `takeOverPayments` look for it by its external id.
- NetSuite takes a payment of more than is still owed, and lowers it in silence, first the tax that
  was withheld. One for a bill that is paid or on payment hold it refuses, with words that say
  neither. So what is open is read right before the payments of a batch are sent (`withoutMisfits`).
- A transaction that was voided keeps its external id. NetSuite answers a write to it with success
  and changes nothing, so a payment is looked for before it is sent, and a voided one is not taken
  for paid.
- Lists and postings are read with SuiteQL. An expense report's own currency and dates are not
  there, so its lines are read from the REST record.
- Tax withheld from a bill is the discount of its line in the payment
  (`vendorPayment.apply.items[].disc`), which is what the Israeli report on withheld tax adds up.
  The total in `custbody_il_wht_totalamount` is for people to see.
- The fields whose names contain `_il_` belong to the Israeli localization. NetSuite accepts one
  that the form of the record does not show, and drops it in silence, so what matters is read back
  (`receipts_kept`).
- What a field can be set to, such as the forms of a record type, comes from the
  [select-options operation](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/article_0115100241.html):
  a `POST` that creates nothing, because of its `Accept` header.
- A journal entry has no unpaid amount until something pays it, so what a line still owes is
  `STILL_OWED` in `helpers/suiteql.helper.ts`. Reading the column alone makes a new entry look paid.
- A query leaves out a deleted record and one that the role may not see alike. Only asking for the
  record itself tells them apart (`recordExists`), and only a deleted one lets its expenses be sent
  again.
- NetSuite takes 5 to 12 seconds for each write. Whatever writes a list uses `workInParts`: two at a
  time, and nothing new after 25 seconds. The browser asks again until nothing waits. Payments go
  one at a time: NetSuite gives two that are made at the same moment the same number.
- A journal entry has no due date in NetSuite, so `openPayables` takes it from
  `netsuite_expense_documents` for the entries that Accounter sent.
- Charging another company writes an `advInterCompanyJournalEntry`, which every query sees as a
  `Journal`. How its lines say which company owes depends on the account: the due to/from subsidiary
  on one marked for elimination, the customer or vendor that represents the other company on a
  receivable or payable one, and nothing on any other. NetSuite refuses each of them on the wrong
  kind of account (`groupBalance`). Whether a charge is out of date is told by comparing, account by
  account, what it moved with what the trip costs now.
- The entry of excess expenses and the one that charges another company are known by their external
  ids (`helpers/external-ids.helper.ts`), also when they still wait for approval and are in no
  report. Before one is written, `tripInNetSuite` looks for whatever NetSuite has under the ids of
  that trip, so there is never a second one: not after an answer that was lost, after a void, nor
  after two people were merged in Accounter.
- NetSuite gives every line of a journal entry or an expense report a new number when the record is
  written again. What Accounter writes, for this business or for another one on the same account, is
  written again often. So a line of such a record that was brought in is known by its place in it
  (`lineKey`), and a line of an entry that moves the costs of a trip by its account.
- Tests run against a NetSuite in memory (`packages/server/src/__tests__/helpers/fake-netsuite.ts`),
  which answers the same queries and keeps what was written.
