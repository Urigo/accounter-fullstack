# Israeli payroll software: market scan and feature inventory

Prepared 2026-12-12 as input for an open-source payroll module in Accounter.

## Method and caveats

- Sources: vendors' own product pages, two Israeli comparison articles (Bizmo, June 2026;
  SystemCompare, updated October 2026), and official or semi-official references (Bituach Leumi, Kol
  Zchut, gov.il). Every claim carries a URL.
- Several sites could not be read: gov.il service pages and oketz.co.il returned HTTP 403. Where a
  claim rests on a search-result snippet or on a third-party comparison and not on the vendor's own
  page, it is marked **(third-party)**. Anything I could not confirm is marked **(unverified)**.
- An empty matrix cell means "not found on the public pages", not "the product lacks it". The large
  vendors (Hilan, Malam, Michpal) document very little publicly: they certainly do 102/126/106 and
  pension files, but their marketing pages do not spell it out.
- Rates and amounts below are the ones I found on the date above. They change every January, and
  some change in April or July. Do not hard-code them.

### Naming corrections to the brief

- **Tamal (תמל) and Shiklulit (שקלולית/שיקלולית) are one vendor.** T.M.L. (ט.מ.ל., Bnei Brak) sells
  the Shiklulit payroll program, Shiklulit Up (cloud portal) and TML Pension.
  [tamal.co.il](https://www.tamal.co.il/),
  [Shiklulit user guide (PDF)](https://www.tamal.co.il/wp-content/uploads/2024/02/מדריך-למשתמש-שיקלולית.pdf)
- **Malam Team (מלם תים)**: the payroll business today markets itself as **Malam Payroll / מלם שכר
  פלוס** (malam-payroll.com). I did not find a current product called "Malam Team" payroll.
  **(unverified whether the rename is formal)**
- **Oketz (עוקץ)**: the vendor is **עוקץ מערכות** ("עוקץ שכר"), a payroll and attendance software
  house. Its site blocks automated reads (HTTP 403), so its feature list is unverified.
- **Not found at all**: "תלוש בקליק", "Wizer" (as a payroll product), "Easy Pay", "Wing" and
  "TimeOff" as Israeli payroll or attendance products. Searches returned nothing matching. Treat
  them as **unverified / possibly nonexistent under those names**.
- **No payroll found** in Morning (Green Invoice), iCount or SUMIT. Their public pages cover
  invoicing, bookkeeping and collections only.

---

## 1. Products

### 1.1 Hilan (חילן), incl. HILANET and Hilan Mobile

- **Target customer:** mid-size and large organisations across sectors (high-tech, banking,
  academia, municipalities, healthcare, retail). Bizmo puts it at "businesses with 20+ employees"
  with a relatively high monthly minimum. [hilan.co.il](https://www.hilan.co.il/),
  [Bizmo](https://www.bizmo.co.il/%D7%AA%D7%95%D7%9B%D7%A0%D7%AA-%D7%A9%D7%9B%D7%A8-%D7%9C%D7%A2%D7%A1%D7%A7-%D7%A7%D7%98%D7%9F-%D7%94%D7%A9%D7%95%D7%95%D7%90%D7%AA-%D7%9E%D7%A2%D7%A8%D7%9B%D7%95%D7%AA-%D7%95%D7%9B%D7%9E%D7%94-%D7%96/)
- **Pricing:** not published. About ₪20–40 per employee per month **(third-party: Bizmo)**.
- **Model:** cloud software plus BPO. Hilan BPO offers outsourced payroll and attendance accounting.
  One shared database covers payroll, attendance, pension and analytics. Cloud is ISO 27001
  certified.
- **Notable features:**
  - **Digital 101:** electronic signature as the authenticating factor; a step-by-step form with
    validations against Tax Authority rules; email and in-system reminders; payroll staff see which
    fields the employee changed; data enters payroll only after approval, with no re-keying; the Tax
    Authority approved the process.
    [101 Digital](https://www.hilan.co.il/פתרונות-ומוצרים/חילן-שכר/101-דיגיטלי/)
  - **HILANET / digital payroll:** payslip history, past 106 and 101 forms, absence balances,
    self-service updates to personal details (marital status, children, bank account) through
    approval workflows, pension contribution view, gross-to-net comparisons across months, manager
    reports, email alerts.
    [Digital payroll](https://www.hilan.co.il/פתרונות-ומוצרים/חילן-שכר/שכר-בדיגיטל/)
  - **Hilan Mobile:** payslips, attendance, absences, project reporting, and joining or switching
    pension and study funds from the app.
  - **Regulatory control (Hilan Analytics):** flags over 12 hours a day, too little rest between
    shifts, night-work limits, weekly overtime caps (incl. pregnant and youth employees), work on
    the weekly rest day, fewer than 7 consecutive vacation days a year, employee age, a missing
    pension agreement, a pension rate below the extension order, and an hourly wage below minimum
    wage. [Regulatory control](https://www.hilan.co.il/פתרונות-ומוצרים/חילן-אנליטיקס/בקרת-רגולציה/)
  - **Pension:** payment clearing, error correction and a "negative interface", severance balances
    pulled from the funds and passed to the Tax Authority, data for Form 161, and periodic severance
    reports. [Hilan Pension](https://www.hilan.co.il/פתרונות-ומוצרים/חילן-פנסיה/)
  - Also: wage-agreement implementation, "ongoing updates" when legislation changes,
    contractor-worker control, mobile expense reporting, and SAP Payroll for SAP shops.
    [Payroll management](https://www.hilan.co.il/פתרונות-ומוצרים/חילן-שכר/ניהול-שכר/)

### 1.2 Malam Payroll / מלם שכר פלוס (formerly Malam Team payroll)

- **Target customer:** organisations of 50+ employees; contact forms start at 51 employees. Strong
  in the public sector. Also sells BPO. [Payroll systems](https://www.malam-payroll.com/מערכות-שכר/)
- **Pricing:** quote only. The cloud product NeoPay charges per payslip actually issued
  **(third-party: [SystemCompare](https://systemcompare.co.il/best/payroll/))**.
- **Notable features:**
  - A tax engine that "updates with legislation and optimizes tax alternatives"; wizards for salary
    rules and wage agreements; retroactive calculation; hierarchical permissions.
  - Interfaces to Bituach Leumi and to institutional bodies; Form 161; **digital Bituach Leumi
    claims for reserve duty and work accidents**.
  - **Digital 101:** pre-filled from payroll data, logic checks, employer digital signature, status
    monitoring, change tracking, archive in the employee file.
    [Digital 101](https://www.malam-payroll.com/%D7%9E%D7%A2%D7%A8%D7%9B%D7%AA-%D7%98%D7%95%D7%A4%D7%A1-101-%D7%93%D7%99%D7%92%D7%99%D7%98%D7%9C%D7%99/)
  - **Online payslip / HRM portal:** current and past payslips, PDF download, a full year as a ZIP
    together with the 106, pension and study-fund guides, trend charts, data-change requests with
    manager approval. Mobile app "תלוש אונליין"
    ([App Store](https://apps.apple.com/il/app/%D7%AA%D7%9C%D7%95%D7%A9-%D7%90%D7%95%D7%A0%D7%9C%D7%99%D7%99%D7%9F/id1211201649)).
  - **Salary simulator:** individual and group what-ifs on the real rules, in a separate database;
    compares gross, net and employer cost.
  - **BEPLUS:** BI anomaly detection against history.
  - Attendance (TRM, Synerion), HR, pension operations service.

### 1.3 Michpal (מיכפל), Formula Systems group; includes Unique

- **Target customer:** payroll bureaus, CPAs, tax advisers and bookkeepers, plus employers. Desktop
  software with a licence. It claims 7,000+ organisations
  ([Formula Systems](https://formulasystems.com/en/group-structure/0ba60510-9cea-418f-9e88-6e510ae951cf)).
  Unique, a subsidiary, runs payroll for the Ministry of Education's teachers
  ([Hamichlol](https://www.hamichlol.org.il/%D7%9E%D7%99%D7%9B%D7%A4%D7%9C)).
- **Pricing:** annual licence by quote. The licence runs per calendar year: the site has a 2027
  renewal page and the current licence expires 31.12.2026. About ₪15–30 per employee per month
  **(third-party: Bizmo)**. Pension transmission add-on from ₪19 a month + ₪3.5 per reported ID,
  before VAT **(third-party: SystemCompare)**.
- **Notable features:** [michpal.co.il](https://www.michpal.co.il/),
  [Michpal Payroll](https://www.michpal.co.il/Michpal.aspx),
  [Portal](https://www.michpal.co.il/Portal.aspx)
  - Payroll "from 101 to pension"; regulatory updates; Excel and pivot export; **project-based
    accounting journal entries** and a cost-estimate report; secure digital payslip distribution
    under the Wage Protection Law (the page cites Amendments 13 and 24).
  - **Portal+:** digital 101 with attachments and an online link into the payroll program,
    payslips, 106. The representative uploads cost, balance and vacation-balance reports for the
    client.
  - **Pension tiers:** _Shidur_ (you transmit from payroll), _Pensya+_ (Michpal resolves errors with
    the funds), _Pensya 360_ (full outsourced pension ops for bureaus: fund transfers, unified
    files, errors).
  - Attendance plus a clock-in app; _Michpal Yeda_ (a labour-law and tax knowledge service);
    _Michpal Shtachim_ (workers from the territories employed inside the Green Line).
  - A MASAV payment file **(third-party: SystemCompare)**.
  - Unique's employee app "תלוש" shows payslips, annual summaries, 106 and 101
    ([App Store](https://apps.apple.com/il/app/uniqu%D0%B5/id1173606714)).

### 1.4 T.M.L. (תמל): Shiklulit, Shiklulit Up, TML Pension

- **Target customer:** "businesses of all sizes", payroll professionals and accounting firms.
  Shiklulit is a Windows program.
  [Shiklulit](https://www.tamal.co.il/products/%d7%a9%d7%99%d7%a7%d7%9c%d7%95%d7%9c%d7%99%d7%aa/)
- **Pricing:** not published (package inquiry form).
- **Notable features:**
  - Net-to-gross and gross-to-net calculation; employer-cost simulation; salary templates per
    company; ready-made reports, a report generator, multi-year pivot comparisons.
  - **Form 102 sent to the Tax Authority via API** (for authorised representatives only).
  - **Donation data pulled from the Tax Authority via API** for the section 46 donation credit on
    the payslip.
  - Automatic software updates based on Tax Authority and Bituach Leumi publications.
  - **TML Pension:** an automatic interface to all pension, provident and study funds. **TML Pension
    Pro:** outsourced pension operations, incl. corrections.
  - **Shiklulit Up** (cloud portal): digitally signed 101 approved by the Tax Authority, a 101
    management screen, a **data-comparison interface** (diff against existing data), integrity
    checks, one-click import into payroll, automatic set-up of new employees, payslips, 106, mobile
    app, roles, 2FA, **SSO via Auth0**, ISO 27001 and SOC 2 Type 2, full English UI.
    [Shiklulit Up](https://www.tamal.co.il/products/shiklulit-up/)

### 1.5 Synel (סינאל) Harmony

- **Target customer:** organisations of 30+ employees with complex wage agreements, attendance-heavy
  workplaces **(third-party: SystemCompare)**. Synel claims 10,000+ customers in Israel
  ([Synel](https://www.synel.com/news/harmony-modular-software/)).
- **Pricing:** cloud ₪500 a month before VAT for up to 30 employees, 36-month commitment, ₪1,500
  set-up **(third-party: SystemCompare, from a 2020 price list)**.
- **Notable features:** modular attendance, scheduling and absence management with payroll
  calculation and payslips
  ([Psagot case study](https://www.synel.com/news/synel-has-successfully-implemented-an-integrated-system-to-manage-the-workforce-at-psagot-investment-house));
  an electronic 101 "authorized by the Israel Tax Authority"
  ([2016 page](https://www.synel.com/news/e-101-form/)); a Harmony Smart app with 101, 106 and
  e-payslip ([App Store](https://apps.apple.com/us/app/id1487604051)); configurable export to other
  payroll and ERP systems.

### 1.6 Oketz (עוקץ מערכות / עוקץ שכר)

- **Target customer:** small businesses and payroll service bureaus; "established product, less
  modern interface" **(third-party: Bizmo)**. About ₪15–30 per employee per month **(third-party)**.
- **Features: unverified.** The vendor site returned HTTP 403. The company publishes payslip-error
  surveys: 16.5% of 3,265 payslips had calculation errors
  ([Walla](https://finance.walla.co.il/item/3555312)), and common errors fell about 45% in H1 2026,
  which it credits to AI review
  ([Israel Hayom](https://www.israelhayom.co.il/business/article/21137565)). These surveys suggest
  it sells a payslip-audit or checking capability. **(unverified)**

### 1.7 Hashavshevet payroll (חשבשבת שכר)

- **Target customer:** businesses already keeping their books in Hashavshevet. An installed product.
- **Pricing:** about ₪12–25 per employee per month plus an annual licence **(third-party: Bizmo)**.
- **Features: largely unverified.** The H-ERP site lists only an "HR management" module
  ([h-erp.co.il](https://www.h-erp.co.il/%D7%A0%D7%99%D7%94%D7%95%D7%9C-%D7%9E%D7%A9%D7%90%D7%91%D7%99-%D7%90%D7%A0%D7%95%D7%A9/)).
  Job ads and Ministry of Education payroll curricula confirm a payroll program is in use
  ([curriculum PDF](https://meyda.education.gov.il/files/Pop/0files/industry-business-management-entrepreneurship/Accounting-payroll-training.pdf)).
  Its selling point is the link between payroll and the ledger.

### 1.8 Rivhit payroll (ריווחית שכר)

- **Target customer:** bookkeeping and representative firms, payroll accountants, and small
  businesses with payroll know-how. Standalone, so it does not need Rivhit bookkeeping.
- **Pricing (public):** ₪2,500 + VAT a year; first-year promotion ₪2,085; one-month free trial.
  Covers **unlimited users, companies and payslips**; version updates and support by payroll
  accountants included. [Business page](https://www.rivhit.co.il/מערכת-שכר-לעסקים/),
  [Accountants page](https://www.rivhit.co.il/תוכנת-שכר/)
- **Notable features:** 102, 106, 126 and the 101 employee card; **payroll voucher (פקודת משכורת)**
  for the books; labour-cost and trend reports; bank, insurer and company reports; unified-structure
  pension files; **MASAV** salary transfers; Bituach Leumi reporting from inside the software;
  AI-assisted data migration from another system ("about 10 minutes"); updates to tax brackets,
  credit points and NI rates included. Release notes:
  [1.38.000 (PDF)](https://www.rivhit.co.il/wp-content/uploads/2023/01/עדכונים-בתוכנת-שכר-מהדורה-1.38.000.pdf).

### 1.9 Priority Payroll

- **Target customer:** Priority ERP customers, fast-growing or high-turnover organisations. An
  add-on to Priority ERP packages, priced by quote.
  [Priority Payroll](https://www.priority-software.com/il/erp/payroll/)
- **Notable features:** income tax and NI per current brackets, with regulatory updates pushed by
  Priority's team; digital 101 and 106; encrypted payslips; pension via the unified interface to the
  clearinghouse; an **online NI connection (WCF)**; a payroll simulator; native attendance;
  **automatic payroll journal entries**; Workspace portal with manager approvals; EasyBoard mobile
  onboarding; AI agents for maternity, pension and reserve-duty updates; anomaly detection; ISO
  27001 and SOC 2.

### 1.10 Maskoreshet (משכורשת): cloud, aimed at small employers

- **Target customer:** small employers (1–2 payslips upwards), larger employers, and
  representatives. [maskoreshet.co.il](https://maskoreshet.co.il/)
- **Pricing:** first year free for up to 4 employees, then ₪15 per employee per month; ₪69 a month
  for 5–50 employees, before VAT **(third-party: SystemCompare)**. The vendor's page links to a
  price list without numbers.
- **Notable features (vendor page):** online 101 that the employee signs and the employer approves,
  then imports in one click; a **payslip release day** with email and SMS delivery; unified-format
  pension files and email reports to insurers; 102 to the Tax Authority; **126, and the monthly 100
  and 102, transmitted to NI**; checks of employee details against NI; **MASAV** file incl.
  advances; an employee area (payslips, update details, sign 101, report sick days, upload
  documents); web and mobile clock-in; export to accounting systems; **JSON API** to create and
  update employees and monthly salary inputs, read payslips as JSON or PDF, and upload time-clock
  data; SaaS updates with dated release notes.

### 1.11 Celery (סלרי): cloud

- **Target customer:** payroll bureaus and CPA firms, small businesses ("no payroll knowledge
  needed"), larger HR teams via API. [celery.co.il](https://celery.co.il/)
- **Pricing:** free sign-up, "pay only for what you need". No figures.
- **Features:** digital 101 pre-filled from previous years, mobile; one-click payslip send with a
  customisable design; digital employee file; API; automatic updates and backups. Pension, 102/126
  and MASAV are not mentioned on the page **(unverified)**.

### 1.12 Har-Gal (הר-גל שכר)

- Organisations with a payroll department and complex agreements. Quote only. Listed with
  102/126/106, pension interface, digital payslips and portal, digital 101 and attendance
  **(third-party only: SystemCompare)**.

### 1.13 HiBob (Bob)

- An HRIS (Israeli-founded, HQ London). **No native Israeli payroll found.** It partnered with
  Papaya Global for payroll in 2023
  ([HiBob news](https://www.hibob.com/news/papaya-global-and-hibob-partner-to-offer-payroll-management/))
  and launched native **US** payroll with GA on 2026-01-01
  ([HiBob news](https://www.hibob.com/news/hibob-launches-native-us-payroll-to-cut-complexity-and-drive-confidence-for-smbs/)).
  In Israel, Bob is used as the HR front end that feeds a local payroll engine. Integrations with
  specific Israeli engines are **unverified**.

### 1.14 Papaya Global, Deel, Rippling (global platforms)

- **Papaya Global:** Israeli-founded global payroll and EOR, aimed at multinationals. Claims of a
  Form 101 module and Maslaka pension integration appear only in comparison content **(third-party,
  unverified)**.
- **Deel:** EOR in Israel (Deel is the legal employer) and Deel Payroll. For Israel it automates
  withholding, social insurance, payslips and government reporting, and "updates when tax rates or
  minimum wage rules change". Onboarding registers the employee with Bituach Leumi and collects
  Form 101. [Deel guide](https://www.deel.com/blog/manage-employment-and-payroll-in-israel/),
  [Deel Israel](https://deel.com/employees/israel). Whether it runs a local engine or a partner is
  **unverified**.
- **Rippling:** claims it calculates and files payroll taxes worldwide and asks Israeli hires for
  Form 101 ([Rippling](https://www.rippling.com/en-IE/country-hiring/israel-employees)). A
  competitor (Mercans) says Deel, Remote and Rippling run Israel through partner networks
  ([Mercans](https://dsr.mercans.com/?p=776)). **(unverified either way)**
- **Relevance for Accounter:** the target company uses Deel for foreign **contractors**, not for
  Israeli employees. Those payments are vendor invoices (Accounter already has a `deel` module), not
  payroll.

### 1.15 Bookkeeping and invoicing apps (Morning / Green Invoice, iCount, SUMIT)

- No payroll or payslip feature found on their public pages. [Morning](https://greeninvoice.co.il/),
  [iCount features](https://icount.net/features), [SUMIT](https://sumit.co.il/). This is a gap in
  the SMB "all-in-one" market that an Accounter module could fill.

### 1.16 Employee-side and attendance apps

- **Employee payslip viewers** tied to an engine: Malam "תלוש אונליין", Unique "תלוש", Synel Harmony
  Smart, Hilan Mobile, Shiklulit Up app.
- **"השכר שלי"** is an _employee-side_ shift and pay calculator that produces a personal payslip
  estimate. It is not an employer product ([App Store](https://apps.apple.com/us/app/id511620762)).
- **Attendance and shift apps:** ShiftOrganizer
  ([App Store](https://apps.apple.com/il/app/shiftorganizer/id1247281473)), Timewatch
  ([App Store](https://apps.apple.com/us/app/id685998005)), Migdalor clock-in. None documents a
  direct payroll export publicly **(unverified)**.

### 1.17 Price landscape summary (for positioning)

| Option                                  | Typical price                                         | Source                          |
| --------------------------------------- | ----------------------------------------------------- | ------------------------------- |
| Payroll bureau / CPA                    | ₪30–60 per payslip                                    | Bizmo (third-party)             |
| Michpal, Oketz                          | ₪15–30 per employee per month                         | Bizmo                           |
| Hilan                                   | ₪20–40 per employee per month + minimum               | Bizmo                           |
| Hashavshevet payroll                    | ₪12–25 per employee per month + licence               | Bizmo                           |
| Rivhit                                  | ₪2,500 a year flat, unlimited                         | Vendor                          |
| Maskoreshet                             | free year 1 (≤4 employees); ₪69 a month (5–50)        | SystemCompare                   |
| Synel Harmony cloud                     | ₪500 a month (≤30 employees), 36 months, ₪1,500 setup | SystemCompare (2020 price list) |
| One-off set-up and migration            | ₪500–2,500                                            | Bizmo                           |
| External payroll-accountant supervision | ₪300–1,200 a month                                    | Bizmo                           |

---

## 2. Consolidated feature matrix

**Legend:** ● = stated on the vendor's own page · ○ = third-party claim only · blank = not found
publicly (unknown, not necessarily absent). **Columns:** HIL Hilan · MLM Malam · MCH Michpal · TML
T.M.L./Shiklulit · SYN Synel Harmony · PRI Priority · RIV Rivhit · MSK Maskoreshet · CEL Celery ·
DEEL Deel (Israel payroll/EOR). Oketz and Hashavshevet are left out: nothing could be verified for
them.

### 2.1 Employee master data and history

| Feature                                                 | HIL | MLM | MCH | TML | SYN | PRI | RIV | MSK | CEL | DEEL |
| ------------------------------------------------------- | --- | --- | --- | --- | --- | --- | --- | --- | --- | ---- |
| Employee file / digital employee record                 | ●   | ●   |     | ●   | ●   | ●   |     | ●   | ●   | ●    |
| Employee self-service updates of details, with approval | ●   | ●   |     |     |     | ●   |     | ●   |     |      |
| Digital onboarding sets the employee up in payroll      |     |     |     | ●   |     | ●   |     |     |     | ●    |
| Document upload by the employee                         |     |     | ●   |     |     |     |     | ●   |     |      |

Regulatory anchor: the wage ledger (פנקס שכר), section 24 of the Wage Protection Law, must hold ID,
seniority, scope of work, rates, every component and deduction, payment method and bank, vacation
and sick balances, and the minimum wage that applies. It must be recorded no later than the 9th day
after the pay date. [Kol Zchut: wage ledger](https://www.kolzchut.org.il/he/ניהול_פנקס_שכר). An
effective-dated history is needed to rebuild past payslips and retroactive differences (MLM ● retro
calculation).

### 2.2 Form 101

| Feature                                             | HIL | MLM | MCH | TML | SYN | PRI | RIV | MSK | CEL | DEEL |
| --------------------------------------------------- | --- | --- | --- | --- | --- | --- | --- | --- | --- | ---- |
| Digital 101, Tax Authority approved                 | ●   | ●   | ●   | ●   | ●   | ●   | ●¹  | ●   | ●   | ●    |
| Digital signature (employee and/or employer)        | ●   | ●   |     | ●   |     |     |     | ●   |     |      |
| Pre-fill from payroll or last year (annual renewal) |     | ●   |     |     |     |     |     |     | ●   |      |
| Change tracking / diff for the payroll clerk        | ●   | ●   |     | ●   |     |     |     |     |     |      |
| Validations against Tax Authority rules             | ●   | ●   |     | ●   |     |     |     |     |     |      |
| Attachments (proofs)                                |     |     | ●   |     |     |     |     | ●   |     |      |
| Employer approval, then auto-import into payroll    | ●   |     | ●   | ●   |     | ●   |     | ●   |     |      |
| Reminders / status monitoring                       | ●   | ●   |     |     |     |     |     |     |     |      |

¹ Rivhit lists "card 101" among its outputs; whether this means a digital employee flow is not
stated.

Regulatory anchor: an employee must submit Form 101 within 7 days of starting work (or by the first
pay day), by 1 January of every tax year, and within 7 days of any change (section ז, "change
notice"). Without it, tax may be withheld at the maximum rate. Section ט covers tax coordination;
section ח covers credit points and exemptions, incl. eligible towns (12 months' residence plus a
confirmation). [Kol Zchut: Form 101](https://www.kolzchut.org.il/he/טופס_101). **A system that
produces an electronic 101 needs Tax Authority approval.** The software house applies at least 4
months before the tax year in which it distributes the system
([gov.il service](https://www.gov.il/en/service/itc-application-for-electronic-101), read via a
search snippet; the page itself returned 403).

### 2.3 Tax calculation

| Feature                                                  | HIL | MLM | MCH | TML | SYN | PRI | RIV | MSK | CEL | DEEL |
| -------------------------------------------------------- | --- | --- | --- | --- | --- | --- | --- | --- | --- | ---- |
| Income tax per current brackets                          | ●   | ●   | ●   | ●   | ●   | ●   | ●   | ●   | ●   | ●    |
| Credit points maintained automatically from law updates  |     |     |     |     |     |     | ●   |     |     |      |
| "Tax optimisation" / choosing the better tax alternative |     | ●   |     |     |     |     |     |     |     |      |
| Section 46 donations pulled from the Tax Authority (API) |     |     |     | ●   |     |     |     |     |     |      |
| Gross-to-net and net-to-gross                            |     | ●   |     | ●   |     |     |     |     |     |      |
| Workers from the territories (שטחים)                     |     |     | ●   |     |     |     |     |     |     |      |

**Not documented publicly by any vendor:** cumulative tax (מצטבר), tax coordination handling, surtax
(section 121B), section 47 / 45a pension credits and deductions, eligible-town credits,
foreign-worker rules and controlling-shareholder rules. All are standard in a full engine, but no
marketing page names them, so the whole row is **unverified per vendor**. They are required by the
Income Tax Ordinance and Tax Authority instructions. Treat them as table stakes, not
differentiators.

### 2.4 Bituach Leumi

| Feature                                          | HIL | MLM | MCH | TML | SYN | PRI | RIV | MSK | CEL | DEEL |
| ------------------------------------------------ | --- | --- | --- | --- | --- | --- | --- | --- | --- | ---- |
| NI and health contributions calculation          | ○   | ●   |     |     |     | ●   | ●   | ●   |     | ●    |
| 102 / online monthly report sent from the system | ○   | ●   |     | ●²  |     | ●   | ●   | ●   |     | ●    |
| Individual monthly file (100) sent online        |     |     |     |     |     |     |     | ●   |     |      |
| 126 (annual / half-year)                         | ○   |     |     |     |     |     | ●   | ●   |     |      |
| Checking employee details against NI             |     |     |     |     |     |     |     | ●   |     |      |
| Reserve-duty / work-accident claims, digitally   |     | ●   |     |     |     | ●³  |     |     |     |      |
| Maternity handling                               |     |     |     |     |     | ●³  |     |     |     |      |

² TML sends the 102 to the **Tax Authority** via API. ³ Priority's "AI agents" handle maternity and
reserve duty updates.

Regulatory anchor: since a November 2020 amendment to **section 355 of the NI Law**, employers must
report online: the general monthly 102 **and** the individual monthly file (100). That applies to
employers of 180+ from the May 2021 report and to all others from the October 2021 report. Paper is
not accepted, and a late individual report counts as non-reporting.
[BTL: mandatory online reporting](https://www.btl.gov.il/Insurance/Maasik/Pages/personal100.aspx).
Reporting and payment are due on the 15th for the previous month
([gov.il 102](https://www.gov.il/he/service/socialsecuritypaymentforemployees)). **Controlling
shareholders** still need individual detail on the back of the 102; without it the report counts as
non-reporting. They have their own rate column (the BTL table shows 19.34% in total from 2025-02-01;
check the split). [BTL rates](https://www.btl.gov.il/Insurance/Rates/Pages/לעובדים%20שכירים.aspx),
[2017 employer circular (PDF)](https://btl.gov.il/Insurance/HozrimBituah/Hozrim/%d7%90%d7%99%d7%92%d7%a8%d7%aa%20%d7%9c%d7%9e%d7%a2%d7%a1%d7%99%d7%a7%20%d7%9c%d7%a9%d7%a0%d7%aa%202017.pdf).
126 file specs for software houses:
[BTL 126 circular (PDF)](https://www.btl.gov.il/Insurance/HozrimBituah/Hozrim/%d7%97%d7%95%d7%96%d7%a8%20126%20-%20%d7%9c%d7%91%d7%aa%d7%99%20%d7%aa%d7%95%d7%9b%d7%a0%d7%94%20%d7%9c%d7%a9%d7%9b%d7%95%d7%aa%20%d7%a9%d7%99%d7%a8%d7%95%d7%aa%20%d7%95%d7%9e%d7%a2%d7%a1%d7%99%d7%a7%d7%99%d7%9d.pdf).
The exact 126 annual and half-year deadlines are **not verified here**.

### 2.5 Pensions and training funds

| Feature                                                         | HIL | MLM | MCH | TML | SYN | PRI | RIV | MSK | CEL | DEEL |
| --------------------------------------------------------------- | --- | --- | --- | --- | --- | --- | --- | --- | --- | ---- |
| Unified employer-interface file (ממשק אחיד) to the funds        | ○   | ●   | ●   | ●   | ○   | ●   | ●   | ●   |     | ●⁴   |
| Outsourced pension operations / error resolution with the funds | ●   | ●   | ●   | ●   |     |     |     |     |     |      |
| Severance balances from the funds; section 14 tracking          | ●   |     |     |     |     |     |     |     |     |      |
| Form 161 on termination                                         | ●   | ●   |     |     |     |     |     |     |     |      |
| Employee joins or switches funds in the app                     | ●   |     |     |     |     |     |     |     |     |      |
| Pension-rate compliance check (extension order)                 | ●   |     |     |     |     |     |     |     |     |      |

⁴ Deel lists pension and severance as statutory benefits in the EOR. Its pension-clearing mechanism
is not described.

Regulatory anchor: every employer that deposits to a provident, pension or study fund must report
through a **machine-readable, uniform-structure file**, phased in by headcount. It covers 3–9
employees from 2023-02-19 and **fewer than 3 from 2025-02-01**, so it now applies to all employers.
The report goes in when the money is transferred. The Capital Market Commissioner may fine up to
₪200,000 per violation. Sources: Control of Financial Services (Provident Funds) (Payments to
Provident Funds) Regulations; circulars 2015-9-35, 2021-9-8, 2022-9-8 and 2023-9-7.
[Kol Zchut](https://www.kolzchut.org.il/he/דיווח_מקוון_של_מעסיק_על_הפקדות_לביטוח_פנסיוני_לקרן_השתלמות_ולקופת_גמל),
[Malam note on <3 employees](https://www.malam-payroll.com/%D7%97%D7%95%D7%91%D7%AA-%D7%93%D7%99%D7%95%D7%95%D7%97-%D7%9E%D7%9E%D7%95%D7%9B%D7%9F-%D7%91%D7%9E%D7%91%D7%A0%D7%94-%D7%90%D7%97%D7%99%D7%93-%D7%91%D7%90%D7%9E%D7%A6%D7%A2%D7%95%D7%AA-%D7%9E%D7%9E/).
The uniform-protocol spec is updated regularly; the latest update found is from 2026-03-26, with
parts in force from 2027-01-01
([CMA PDF](https://www.gov.il/BlobFolder/dynamiccollectorresultitem/regulation-legislation26326/he/uniform_protocol_update_26.3.2026%20[PDF].pdf)).
The capital-market regulator is also publishing a pension **API** standard
([CMA explanation PDF](https://www.gov.il/BlobFolder/dynamiccollectorresultitem/notice_2025_64/he/API-Pension-Standard-%20Explanation.pdf)).
The mandatory pension extension order rates (employee 6% / employer 6.5% + severance 6% or 8.33%)
are **quoted from third-party guides only**. Check them against the order itself.

### 2.6 Attendance and absences

| Feature                                                 | HIL | MLM | MCH | TML | SYN | PRI | RIV | MSK | CEL | DEEL |
| ------------------------------------------------------- | --- | --- | --- | --- | --- | --- | --- | --- | --- | ---- |
| Attendance / clock-in integrated with payroll           | ●   | ●   | ●   | ○   | ●   | ●   | ○   | ●   |     |      |
| Vacation and sick balances shown to the employee        | ●   |     | ●⁵  |     | ●   |     |     |     |     |      |
| Employee reports sick days and uploads a certificate    |     |     |     |     |     |     |     | ●   |     |      |
| Hours of Work and Rest Law checks (12h, rest, overtime) | ●   |     |     |     |     |     |     |     |     |      |
| Annual Leave Law check (7 consecutive days)             | ●   |     |     |     |     |     |     |     |     |      |
| Minimum wage check                                      | ●   |     |     |     |     |     |     |     |     |      |

⁵ Michpal: vacation-balance reports uploaded to the portal by the representative.

Regulatory anchors:

- **Sick pay:** accrual of 1.5 days a month, up to 90. Day 1 unpaid, days 2–3 at 50%, from day 4 at
  100% (Sick Pay Law). [Kol Zchut](https://www.kolzchut.org.il/he/דמי_מחלה)
- **Convalescence (הבראה):** after 1 year, retroactively. Private sector: 5 days in year 1, 6 in
  years 2–3, 7 in years 4–10, and so on. ₪451.5 a day for the 2026 recreation year (extension order,
  2023-09-11). [Kol Zchut](https://www.kolzchut.org.il/he/דמי_הבראה)
- **Minimum wage:** ₪6,443.85 a month / ₪35.40 an hour from 2026-04-01.
  [Kol Zchut](https://www.kolzchut.org.il/he/שכר_מינימום)
- Annual Leave Law, Hours of Work and Rest Law and holiday pay are **not fetched here**. Rules as
  encoded by Hilan are listed in §1.1.

### 2.7 Payslip distribution

| Feature                                                | HIL | MLM | MCH | TML | SYN | PRI | RIV | MSK | CEL | DEEL |
| ------------------------------------------------------ | --- | --- | --- | --- | --- | --- | --- | --- | --- | ---- |
| Digital payslip portal                                 | ●   | ●   | ●   | ●   | ●   | ●   | ○   | ●   | ●   | ●    |
| Mobile app                                             | ●   | ●   | ●   | ●   | ●   |     |     | ●   |     | ●    |
| Email / SMS delivery; scheduled release day            |     |     |     |     |     | ●⁶  |     | ●   | ●   |      |
| Form 106 distributed digitally                         | ●   | ●   | ●   | ●   | ●   | ●   | ●   |     |     |      |
| Year of payslips + 106 as one download                 |     | ●   |     |     |     |     |     |     |     |      |
| Payslip analytics (trends, gross-to-net across months) | ●   | ●   |     | ●   |     |     |     |     |     |      |

⁶ Priority: "encrypted payslips".

Regulatory anchor: section 24 of the Wage Protection Law requires a written payslip. The **2017
regulations** (published 2017-07-26) allow electronic delivery (secure site or email) once the
employee consents in writing on the digital consent form in the regulations' schedule. The employee
can withdraw by email, effective the next month. Delivery is due on the date the paper slip would be
due. The employer must let the employee obtain printed copies for at least 7 years. If no
acknowledgement arrives within 5 days, a printed slip must be given within 5 more days. A 2023-03-28
enforcement directive accepts a system notification of availability, subject to conditions.
[Labour Ministry enforcement directive (PDF)](https://www.gov.il/BlobFolder/policy/enforcement-instruction-digital-payment-protection-regulations-2017/he/workers-rights_enforcement-and-exercise-of-rights_digital-tlush.pdf),
[Chamber of Commerce summary](https://www.chamber.org.il/serviceslobby/legal/1856/78378/). These
details come from search snippets of the sources; read the regulation text before implementing.

### 2.8 Bank payments (MASAV)

| Feature                     | HIL | MLM | MCH | TML | SYN | PRI | RIV | MSK | CEL | DEEL |
| --------------------------- | --- | --- | --- | --- | --- | --- | --- | --- | --- | ---- |
| MASAV file for net salaries |     |     | ○   |     |     |     | ●   | ●   |     | n/a  |
| Advances paid via MASAV     |     |     |     |     |     |     |     | ●   |     |      |
| Bank reports                |     |     |     |     |     |     | ●   |     |     |      |

### 2.9 Accounting export

| Feature                                        | HIL | MLM | MCH | TML | SYN | PRI | RIV | MSK | CEL | DEEL |
| ---------------------------------------------- | --- | --- | --- | --- | --- | --- | --- | --- | --- | ---- |
| Payroll journal entry / voucher                |     |     | ●   |     |     | ●   | ●   | ●   |     |      |
| Project or cost-centre allocation in the entry |     |     | ●   |     |     |     |     |     |     |      |
| Native ledger (no export step)                 |     |     |     |     |     | ●   |     |     |     |      |

### 2.10 Compliance checks and alerts

| Feature                                                 | HIL | MLM | MCH | TML | SYN | PRI | RIV | MSK | CEL | DEEL |
| ------------------------------------------------------- | --- | --- | --- | --- | --- | --- | --- | --- | --- | ---- |
| Rule-based regulatory checks (min wage, pension, hours) | ●   |     |     |     |     |     |     |     |     |      |
| Anomaly detection against history (BI / AI)             |     | ●   |     |     |     | ●   |     |     |     |      |
| Data integrity checks on 101 input                      | ●   | ●   |     | ●   |     |     |     |     |     |      |
| Wage Protection Law payslip content compliance          |     |     | ●   |     |     |     |     |     |     |      |

Context: an Oketz survey found calculation errors on 16.5% of the 3,265 payslips sampled
([Walla](https://finance.walla.co.il/item/3555312)). The checks are a real differentiator, not a
nice-to-have.

### 2.11 Law-change updates (how vendors deliver them)

| Vendor       | Mechanism found                                                                                  |
| ------------ | ------------------------------------------------------------------------------------------------ |
| Hilan, Malam | SaaS; "ongoing updates" when legislation changes; tax engine "updates with legislation"          |
| Michpal      | Licence per calendar year (renewal page for 2027); ongoing regulatory updates within the licence |
| T.M.L.       | Automatic software updates based on Tax Authority and NI publications                            |
| Priority     | Updates handled by Priority's team and pushed to customers                                       |
| Rivhit       | Version updates incl. brackets, credit points and NI rates; included in the annual fee           |
| Maskoreshet  | SaaS, always current; dated release notes (e.g. 11/12/2026)                                      |
| Deel         | "Updates when tax rates or minimum wage rules change"                                            |

The common pattern: a mandatory **January release** (new brackets, credit-point value, NI
thresholds, pension ceilings), plus ad-hoc releases for mid-year changes (minimum wage in April,
convalescence rate in July, wartime reserve-duty rules, new uniform-interface versions). None of the
vendors publishes the rate tables as data.

### 2.12 Employer cost, simulation, multi-company, API

| Feature                             | HIL | MLM | MCH | TML | SYN | PRI | RIV | MSK | CEL | DEEL |
| ----------------------------------- | --- | --- | --- | --- | --- | --- | --- | --- | --- | ---- |
| Employer-cost / labour-cost report  |     | ●   | ●   | ●   |     |     | ●   |     |     | ●    |
| What-if simulator                   |     | ●   |     | ●   |     | ●   |     |     |     |      |
| Multi-company / unlimited companies | ○   |     | ●   | ●   |     |     | ●   | ●   | ●   |      |
| Public API                          |     |     |     | ●⁷  |     |     |     | ●   | ●   |      |
| SSO / 2FA                           |     |     |     | ●   |     |     |     |     |     |      |

⁷ T.M.L.'s API is outbound to the Tax Authority, not a public customer API.

---

## 3. Recommendations for Accounter's open-source payroll module

**Target:** an Israeli tech company with 4–20 employees, some of them controlling shareholders, and
foreign contractors paid through Deel.

**Starting point:** Accounter already stores per-employee monthly salary records (base, bonus, gift,
recovery, vacation and sick balances, pension, training fund, severance, NI, health, tax) and books
salary charges (`packages/server/src/modules/salaries`). Today they are imported from an external
payroll provider's output (`insertSalaryRecordsFromFile`). The module should become the **source**
of those records, so the existing ledger path keeps working.

Ordered by value:

1. **Versioned statutory-parameter tables as data**: brackets, credit-point value, surtax threshold,
   NI and health brackets (incl. the controlling-shareholder column), minimum wage, pension and
   study-fund ceilings, convalescence rate, each with effective dates. Vendors' main lock-in is the
   January update; an open, reviewable table that anyone can PR on 1 January removes it. Ref: BTL
   rate table (§2.4); minimum wage (§2.6).
2. **Gross-to-net engine with cumulative tax (מצטבר) and credit points**: the core calculation,
   incl. section 121B surtax and the 45a credit / 47 deduction for pension contributions. Ref:
   Income Tax Ordinance (rate sections and credit points). Every vendor has this; correctness is the
   whole product.
3. **Controlling-shareholder mode per employee**: the separate NI rate column, mandatory individual
   detail on the 102 (otherwise "non-reporting"), and no NI unemployment or insolvency coverage. The
   last point is **unverified, check with BTL**. No SMB product documents this, yet it is the most
   common edge case in a small founder-led company. Ref: BTL rates and the 2016/2017 employer
   circulars (§2.4).
4. **Effective-dated employee master data and a wage ledger**: salary, job percentage, bank account,
   funds, 101 data and seniority with history. This supports retro differences and rebuilding any
   past month. Ref: Wage Protection Law s.24 wage-ledger contents, recorded by the 9th day after the
   pay date ([Kol Zchut](https://www.kolzchut.org.il/he/ניהול_פנקס_שכר)).
5. **Native ledger posting (no export step)**: generate the salary charge and its journal entries
   (gross, employer NI, pension, severance, study fund, liabilities to the Tax Authority, NI and
   funds), and match them to bank transactions. This is Accounter's unfair advantage; only Priority
   does it natively. Michpal adds project allocation, worth having as a cost-centre tag.
6. **Form 102 monthly output**: withholding and NI amounts, the payment schedule (due on the 15th),
   and the online-reporting file incl. the individual monthly file (100). Support bi-monthly
   withholding for small employers **(threshold unverified)**. Ref: NI Law s.355 online-reporting
   duty ([BTL](https://www.btl.gov.il/Insurance/Maasik/Pages/personal100.aspx)).
7. **Pension, study-fund and severance computation**: insured salary, mandatory extension-order
   minimums, a section 14 flag per employee, employer deposits above the ceiling as taxable benefit,
   and study fund above the ceiling. This is the second-largest error source after tax, and Hilan
   checks it. Ref: mandatory pension extension order **(rates to verify)**; Severance Pay Law s.14.
8. **Uniform employer-interface (ממשק אחיד) deposit file**, plus a tracked status per fund. It has
   been mandatory for every employer since 2025-02-01, with fines up to ₪200k. Ref: provident-fund
   payment regulations and CMA circulars (§2.5).
9. **Digital payslip with the legal content, a consent flow and an archive**: all s.24 fields, the
   2017-regulation consent form, the withdrawal path, 7-year availability, and a release
   notification. Ref: Wage Protection Law s.24 and the 2017 electronic-delivery regulations (§2.7).
10. **Form 101 intake with annual renewal, change notices and a diff for the reviewer**: pre-fill
    from last year, attachments, employer approval, then the values flow into the engine. **Legal
    caveat:** distributing an _electronic 101_ requires Tax Authority system approval, applied for
    4+ months before the tax year. Until then, ship a "digitally assisted" flow that produces the
    official PDF for wet or approved e-signature, or seek approval for the project. Ref: §2.2.
11. **Tax coordination (תיאום מס) input**: record the assessor's certificate (rate or threshold per
    source) or 101 section ט, and apply it. Founders and part-time staff often have a second income.
    Ref: Form 101 section ט.
12. **Form 106 annual generation and distribution**, and the **126 annual / half-year file**. These
    are year-end statutory outputs that only exist if the engine owns the data. Ref: BTL 126
    circular for software houses; deadlines **to verify**.
13. **MASAV (or bank-batch) file for net pay and advances**, reconciled against the bank feed
    Accounter already scrapes. Rivhit and Maskoreshet treat it as a basic SMB feature; it closes the
    loop to the bank transaction.
14. **Compliance checks before closing a month**: minimum wage (monthly and hourly), pension at or
    above the extension-order rates and present from the required start date, sick and vacation
    balance arithmetic, payslip-field completeness, and the Annual Leave Law 7-day rule. Hilan sells
    this as an analytics module; for an SMB it prevents fines. Ref: §2.6, §2.10.
15. **Parallel run and reconciliation against the incumbent provider**: import the provider's
    payslips (the existing file import) and diff them line by line against the module's output for N
    months. This is the adoption path; nobody switches payroll without it. Rivhit's "10-minute AI
    migration" shows the demand.
16. **Absence accruals**: vacation (Annual Leave Law), sick (1.5 days a month, 90-day cap,
    0/50/50/100% payout), and convalescence (after 1 year, by seniority, current rate). Ref: Kol
    Zchut sick pay and convalescence (§2.6).
17. **Employer-cost report and a what-if simulator** (gross ↔ net ↔ cost), with budget per employee
    and per tag. Malam and T.M.L. sell this; founders use it for hiring decisions and raises.
18. **Termination workflow**: final pay, vacation payout, severance due versus funds' balances under
    s.14, and Form 161 data. It is rare but high-stakes, and Hilan and Malam treat it as a core
    feature. Ref: Severance Pay Law; Form 161.
19. **Reserve duty (מילואים) and maternity/paternity handling**: keep paying through reserve duty
    and track the NI refund claim; stop salary but keep pension during maternity leave. Wartime
    reserve duty made this frequent (Malam does digital claims; Priority automates updates). **Rules
    to verify with BTL.**
20. **Benefits in kind and grossing-up (שווי)**: car, phone, meals, gifts, and the employer deposits
    above the ceiling from item 7. Common in tech compensation; errors here are invisible until the
    annual audit.
21. **Equity events in payroll**: section 102 income-track and 3(i) amounts reported by the trustee
    or the company and taxed through payroll. Controlling shareholders cannot use the 102
    capital-gains track **(verify)**. Relevant to almost every Israeli startup, and no SMB payroll
    product mentions it.
22. **Multi-company and a role split (owner / payroll accountant / employee)**, reusing Accounter's
    tenancy and sign-in. The external payroll accountant (₪300–1,200 a month supervision, per Bizmo)
    remains part of the workflow and needs their own role.
23. **GraphQL API and MCP tools for every operation** (create employee, monthly inputs, run, read
    payslip as JSON or PDF), on the pattern of Maskoreshet's JSON API. It fits Accounter's
    schema-as-API direction and enables agent-driven monthly runs.
24. **Deel contractors: out of scope for payroll, in scope for people-cost.** Keep them as vendor
    charges (existing `deel` module), but include them in the employer-cost and people-cost reports
    so the founder sees the full team cost. Do not build EOR or foreign payroll.

**Explicitly lower priority for this target:** Hours of Work and Rest Law shift rules, night work,
youth employment, wage agreements, contractor-worker control and attendance hardware. These matter
for hourly and shift workforces, not for a salaried tech team on global overtime. A simple monthly
hours or absence input (or an import from a clock app) is enough.

### Open questions to resolve before design

- Whether an open-source project can obtain (or needs) Tax Authority approval for an electronic 101
  and for 126/856-style file production, and under what entity. **(unverified)**
- Exact current file specs: the BTL 102/100 online file, the 126 file, and the uniform-interface XML
  version in force on 2027-01-01.
- Rules for controlling shareholders on NI branch coverage, severance and pension, and their equity,
  from primary sources (BTL and Tax Authority circulars).
