# Employee expenses and business trips

Employees send in what they paid for the business, somebody approves it, and it lands in the books
with its receipt. What was paid on a trip abroad is also measured against the tax ceilings, for each
traveller.

It shows only in a business that set it up. For sending expenses to NetSuite, see
[NetSuite](../netsuite/README.md).

> This repository is public. Everything here is generic: no real companies or people.

## Who does what

| Who                      | Where             | What                                                                                       |
| ------------------------ | ----------------- | ------------------------------------------------------------------------------------------ |
| Employee                 | My Expenses       | Photographs a receipt, sends it in, opens a trip, and sees what was approved and paid back |
| Manager of an employee   | My Expenses       | Approves or sends back what their people sent, before the bookkeeper sees it as ready      |
| Bookkeeper or accountant | Employee Expenses | Approves, sends back, enters expenses for somebody else, and marks what was paid back      |
| Owner                    | Employee Expenses | All of that, also without waiting for the manager; sets it up and invites people           |

An employee's login opens only their own payslips, their own expenses and those of people they
approve for. It does not open the books, on the screens or through the API.

## Set it up

The owner opens `/expenses/settings` and presses **Set up**. That makes the usual types of expenses,
in English or in Hebrew, and a tax category for business trips when the business has none. From then
on the menu has Employee Expenses. Then:

1. **Types of expenses.** What employees choose from. Each type is for the office, for trips or for
   both. On a trip it counts as a flight, lodging, daily costs, car rental or other, since each has
   its own ceiling. Choose the tax category an office expense goes to: until a type has one, its
   charges wait under "to fix".
2. **People.** Workers of the payroll are there already. Add anybody else, and choose who approves
   first, if anybody does.
3. **Invite** each person who should send in their own. They sign in like everybody else, and see
   only My Expenses and My Payroll.

A business connected to NetSuite can take its expense categories as types instead.

## From a receipt to money back

| Status               | What it means                                                              |
| -------------------- | -------------------------------------------------------------------------- |
| Draft                | Saved by the employee and not sent. Nobody else sees it                    |
| Waiting for approval | Sent. It waits for the manager first, when the employee has one            |
| Sent back            | Somebody said what to correct. The employee corrects it and sends it again |
| Approved             | In the books. The business owes the employee                               |
| Paid back            | The bank transfer, the salary, NetSuite or a person says so                |

The receipt is read when it is chosen, and fills in the date, the amount, the VAT and the merchant.
The employee checks them before sending. Expenses with the same receipt, or two of one employee with
the same date and amount, are marked "Maybe entered twice".

**Approving** makes a charge with an invoice from the employee to the business, which carries the
receipt. An expense of a trip also becomes an expense of the trip. The employee stays owed until one
of these happens:

- the bank transfers to them on the same charge cover all their expenses there,
- their salaries refunded all that the charge owes them,
- NetSuite says that it paid,
- somebody marks it as paid back.

An approval is of the expense as it was read. When the employee corrects it in the meantime, nothing
is approved, and the list is read again. An expense of a trip also waits until its employee is a
traveller of the trip.

An approval can be taken back until the expense is paid or sent to NetSuite, and not once the books
of that day are closed or a salary refunded part of it. What was booked is then deleted.

While an expense is approved:

- The amount, VAT, date, type and sides of its invoice cannot be changed on the charge, and only
  taking back the approval deletes it. The books would say something else than the expense.
- The invoice may move to another charge, such as that of the bank transfer, and the charge may be
  merged into another. The expense goes along with its trip or its tax category, unless the other
  charge already has a tax category or a type.
- Its employee cannot be taken off the trip.

## Business trips

A trip has travellers, and each has their own dates, days that were private, role and travel number.
It can have several stops with the business days in each.

- **Who paid.** Each cost says whether an employee paid it or the business did, by a bank or card
  transaction or, for a business that keeps its books elsewhere, by a bill there.
- **Paying an employee back** is no cost of the trip, since what they paid already is one. When they
  get more than they paid, such as a per diem in the same transfer, the transfer waits under
  "Uncategorized Transactions" until the rest has a category.
- **One bill for several people** is split: a hotel by the nights each one stayed, a flight between
  those who flew, and what the business paid for everybody evenly. What an employee paid is theirs.
  You can set other parts for any cost.
- **An event for the employees** is a trip of its own kind. It is not measured against the ceilings
  of trips.
- **The report of a traveller** has the trip, what is recognised, every expense and the list of
  papers to attach, with lines to sign. It opens from the traveller's row and prints on A4. For the
  accountant it is also an Excel file in Hebrew, with a sheet of the expenses and one of the year's
  ceilings.

### What is recognised

For each traveller, by regulation 2(2) of the income tax regulations on deducting certain expenses
([the Hebrew text](<https://he.wikisource.org/wiki/תקנות_מס_הכנסה_(ניכוי_הוצאות_מסויימות)>)):

| Cost               | Recognised                                                                                                                                                                                                                                                      |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Flights            | In full up to business class. First class up to the price of a business class ticket on the same flight                                                                                                                                                         |
| Lodging            | Nights 1 to 7: up to the ceiling of a night. From night 8: 75% of the cost, and in full up to the lower threshold. On more than 90 nights: up to that threshold, for every night. Trips with fewer than 14 days in Israel between them count nights as one trip |
| Meals and the like | Up to a ceiling a day, which is higher on days with no lodging claimed                                                                                                                                                                                          |
| Car rental         | Up to a ceiling a day, its fuel included                                                                                                                                                                                                                        |
| Other              | In full                                                                                                                                                                                                                                                         |

- In the countries the regulation lists, the ceilings of lodging and of meals are 25% higher. The
  one for a car is not: trips that ended before 2026 keep the higher figure they were reported with.
  On a trip with several stops, each business day counts by where it was spent.
- The rest are excess expenses. They go to the yearly tax report with those of the other trips.
- Private days are left out of the days that the ceilings are counted by.
- Money that came back lowers what the trip cost. The refund of a hotel, a flight or a rented car
  needs no nights, class or days: it lowers what the travellers paid for all of theirs, by their
  parts of it. When some of the nights or days were cancelled, lower them on the bill as well. A
  stay that was cancelled as a whole keeps its nights, as nothing is left of its cost.
- The school of children is recognised up to a ceiling a month for each child, for a traveller who
  stays abroad for more than 10 months in a row, and not at all on shorter stays. Enter it as an
  expense of the kind "other", with the months of school it pays for. The regulation is about
  children under 18, which you check yourselves.

**Every year** the ceilings change with the index. They are rows of
`accounter_schema.business_trips_tax_variables`, one for each year, shared by all businesses. Add
the new year in a migration when the Tax Authority publishes it. Until then a trip is measured by
the last row before it.

## An example company to try it on

`yarn example:trips` fills an **empty** business with made-up trips and expenses. Each of the five
trips has one thing that makes its tax hard to get right:

| Trip              | What to look at                                                                                        |
| ----------------- | ------------------------------------------------------------------------------------------------------ |
| Boston            | 11 nights, two private days, and a car above its ceiling                                               |
| Tokyo and Bangkok | Two stops, one in a country with higher ceilings, a first class flight, less than 14 days after Boston |
| Heraklion         | An event for the employees, with one hotel bill and a boat split between four                          |
| Berlin            | Two travellers with different dates on one hotel bill, a shared taxi, and two expenses still waiting   |
| Athens            | No lodging claimed, so the daily ceiling is the higher one                                             |

It works through the API as an owner of the business, so it runs against any Accounter, and it
refuses a business that has anything in its books.

To let somebody try it on a deployed Accounter:

1. Create a business for it, from `/admin` or with `bootstrapNewClient` (see the
   [super-admin runbook](../super-user/super-admin-runbook.md)).
2. As its owner, make an access token on your account page: limited to this business, for a day, and
   allowed to change data.
3. Fill it. Then revoke the token.

   ```sh
   ACCOUNTER_TOKEN=... yarn example:trips --business BUSINESS_ID --url https://api.example.com/graphql
   ```

4. Invite the person as an accountant, to see it as a bookkeeper does. To see it as an employee too,
   invite another address of theirs from People in the settings of employee expenses.

On a local server, `--dev-user` with the owner's user id takes the place of the token, and
`--without-receipts` skips the files when there is no file storage. `yarn example:trips --help`
lists the options.

## For developers

- Server: `packages/server/src/modules/employee-expenses` (expenses, types, people) and
  `packages/server/src/modules/business-trips` (trips, and what is recognised). Screens:
  `packages/client/src/components/employee-expenses` and `.../business-trips`.
- Approving, taking back and everything they book run in one transaction with the expenses locked
  (`helpers/book-expense.helper.ts`).
- An expense booked from an employee's expense is changed there and not on the trip: the trip's page
  changes only what the ceilings depend on, such as nights.
- `employee_expenses.invoice_id` is the invoice that the expense is booked with. Whatever moves a
  document to another charge calls `followMovedInvoice` in the same transaction, or the cost of a
  trip would be in the books twice. Whatever changes a document asks `assertKeepsExpense` first.
- What refers to a charge or to a person has to follow a merge: `merge-charges.helper.ts` for
  charges, `replaceBusinesses` in `businesses.provider.ts` for people. Travellers are also listed
  inside flights (`attendees`) and hotel stays (`attendees_stay`), where no foreign key tells.
- A query or mutation that asks for a member of the business is closed to an employee's login unless
  it is listed as open to one, in `packages/server/src/shared/helpers/limited-roles.ts`. A new one
  for employees has to be added there.
