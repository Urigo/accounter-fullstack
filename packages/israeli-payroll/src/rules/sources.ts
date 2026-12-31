/**
 * Every source the rules cite. Official sources come first; `secondary` marks Kol Zchut, payroll
 * vendors, law firms and the press. The law watch (`src/law-watch`) re-reads the watchable ones.
 */
export interface Source {
  title: string;
  url: string;
  kind: 'official' | 'secondary';
}

const btl = (file: string) =>
  `https://www.btl.gov.il/Insurance/HozrimBituah/Hozrim/${encodeURIComponent(file)}`;
const itaBooklet = (year: number, lang = 'he') =>
  `https://www.gov.il/BlobFolder/generalpage/income-tax-monthly-deductions-booklet/${lang}/generalInformation_income-tax-monthly-deductions-booklet_monthly-deductions-booklet-${year}.pdf`;
const kz = (page: string) => `https://www.kolzchut.org.il/he/${encodeURIComponent(page)}`;

export const SOURCES = {
  ita_booklet_2021: {
    title: 'Tax Authority, annual deductions booklet 2021 (לוח עזר לחישוב מס הכנסה ממשכורת)',
    url: 'https://www.gov.il/BlobFolder/generalpage/income-tax-annual-deductions-booklet/he/generalInformation_income-tax-yearly-deductions-booklet_yearly-deductions-booklet-2021.pdf',
    kind: 'official',
  },
  ita_booklet_2022: {
    title: 'Tax Authority, monthly deductions booklet 2022',
    url: itaBooklet(2022),
    kind: 'official',
  },
  ita_booklet_2023: {
    title: 'Tax Authority, monthly deductions booklet 2023',
    url: itaBooklet(2023),
    kind: 'official',
  },
  ita_booklet_2024: {
    title: 'Tax Authority, monthly deductions booklet 2024',
    url: itaBooklet(2024),
    kind: 'official',
  },
  ita_booklet_2025: {
    title: 'Tax Authority, monthly deductions booklet 2025 (incl. the 30.4.2025 update)',
    url: itaBooklet(2025),
    kind: 'official',
  },
  ita_booklet_2026: {
    title:
      'Tax Authority, monthly deductions booklet 2026, reissued April 2026 after the bracket law',
    url: itaBooklet(2026),
    kind: 'official',
  },
  ita_inst_07_2025: {
    title:
      'Tax Authority executive instruction 07/2025: parent credit points from 2024, academic degrees, convalescence reduction',
    url: 'https://www.gov.il/BlobFolder/policy/inst-07-2025/he/IncomeTax_inst-07-2025.pdf',
    kind: 'official',
  },
  ita_form_106: {
    title: 'Tax Authority, Form 106 (accessible version, updated 12.2026)',
    url: 'https://www.gov.il/BlobFolder/service/itc-106/he/Service_Pages_Income_tax_itc106-acc.pdf',
    kind: 'official',
  },
  ita_form_126_spec: {
    title: 'Tax Authority, record layout of the 126 file for tax year 2025 (מבנה קובץ 126)',
    url: 'https://www.gov.il/BlobFolder/service/report126/he/Service_Pages_Income_tax_annual-report-2026_126-2025-ACC.pdf',
    kind: 'official',
  },
  ordinance: {
    title: 'Income Tax Ordinance (פקודת מס הכנסה), consolidated text',
    url: 'https://he.wikisource.org/wiki/%D7%A4%D7%A7%D7%95%D7%93%D7%AA_%D7%9E%D7%A1_%D7%94%D7%9B%D7%A0%D7%A1%D7%94',
    kind: 'official',
  },
  withholding_regulations: {
    title: 'Income Tax (Deduction from Salary and Wages) Regulations, 1993',
    url: 'https://he.wikisource.org/wiki/%D7%AA%D7%A7%D7%A0%D7%95%D7%AA_%D7%9E%D7%A1_%D7%94%D7%9B%D7%A0%D7%A1%D7%94_(%D7%A0%D7%99%D7%9B%D7%95%D7%99_%D7%9E%D7%9E%D7%A9%D7%9B%D7%95%D7%A8%D7%AA_%D7%95%D7%9E%D7%A9%D7%9B%D7%A8_%D7%A2%D7%91%D7%95%D7%93%D7%94)',
    kind: 'official',
  },
  law_2022_children_temp: {
    title: 'Parents credit points temporary order, 2022 (+1 point for children 6-12)',
    url: 'https://fs.knesset.gov.il/24/law/24_lsr_624898.pdf',
    kind: 'official',
  },
  law_2023_children_ext: {
    title: 'Extension of the 2022 parents credit points to 2023',
    url: 'https://fs.knesset.gov.il/25/law/25_lsr_2301411.pdf',
    kind: 'official',
  },
  law_amendment_267: {
    title: 'Income Tax Ordinance amendment 267 (2023): parent points for ages 6-17 from 2024',
    url: 'https://fs.knesset.gov.il/25/law/25_lsr_2656507.pdf',
    kind: 'official',
  },
  law_amendment_271: {
    title: 'Income Tax Ordinance amendment 271 (2024): parent points for children up to age 3',
    url: 'https://fs.knesset.gov.il/25/law/25_lsr_4239836.pdf',
    kind: 'official',
  },
  law_amendment_262: {
    title: 'Income Tax Ordinance amendment 262 (2022): new immigrant credit points from 2022',
    url: 'https://fs.knesset.gov.il/24/law/24_lsr_648920.pdf',
    kind: 'official',
  },
  law_2025_freeze: {
    title: 'Economic Efficiency Law 2025: freeze of tax amounts and surtax for 2025-2027',
    url: 'https://fs.knesset.gov.il/25/law/25_lsr_5396578.pdf',
    kind: 'official',
  },
  law_2026_brackets: {
    title:
      'Economic Efficiency Law 2026, chapter ג (31.3.2026): wider 20% and 31% brackets from 1.1.2026',
    url: 'https://fs.knesset.gov.il/25/law/25_lsr_12235101.pdf',
    kind: 'official',
  },
  btl_circ_2021: {
    title: 'BTL employer circular 1491: contributions for 2021',
    url: btl('שינוי בתשלום דמי ביטוח לאומי ודמי ביטוח בריאות לשנת 2021.pdf'),
    kind: 'official',
  },
  btl_circ_2022: {
    title: 'BTL employer circular 1499: contributions for 2022',
    url: btl('שינוי בתשלום דמי ביטוח לאומי ודמי ביטוח בריאות לשנת 2022.pdf'),
    kind: 'official',
  },
  btl_circ_2023: {
    title: 'BTL employer circular 1502: contributions for 2023',
    url: btl('שינוי בתשלום דמי ביטוח לאומי ודמי ביטוח בריאות לשנת 2023.pdf'),
    kind: 'official',
  },
  btl_circ_2024: {
    title: 'BTL employer circular 1511: contributions for 2024',
    url: btl('שינוי בתשלום דמי ביטוח לאומי ודמי ביטוח בריאות לשנת 2024.pdf'),
    kind: 'official',
  },
  btl_circ_2025_jan: {
    title: 'BTL employer circular 1514: contributions for January 2025',
    url: btl('שינוי בתשלום דמי ביטוח לאומי ודמי ביטוח בריאות בחודש ינואר 2025.pdf'),
    kind: 'official',
  },
  btl_circ_2025_feb: {
    title: 'BTL employer circular 1515: contributions from February 2025',
    url: btl('שינוי בתשלום דמי ביטוח לאומי ודמי ביטוח בריאות לשנת 2025 החל מחודש פברואר 2025.pdf'),
    kind: 'official',
  },
  btl_circ_2026: {
    title: 'BTL employer circular 1522: contributions for 2026',
    url: btl('שינוי בתשלום דמי ביטוח לאומי ודמי ביטוח בריאות לשנת 2026.pdf'),
    kind: 'official',
  },
  btl_employer_letter_2026: {
    title:
      'BTL employer letter for 2026 (בל/651): several employers, additional payments, Form 102',
    url: btl('איגרת למעסיק לשנת 2026.pdf'),
    kind: 'official',
  },
  btl_spreading_2014: {
    title:
      'BTL circular: spreading of additional payments, regulation 5 of the NI (Payment of Contributions) Regulations, from 1.6.2014',
    url: btl('שינוי כללי פריסת שכר.pdf'),
    kind: 'official',
  },
  btl_spreading_clarification: {
    title: 'BTL clarifications on spreading an additional payment (2009)',
    url: btl('הבהרות בנושא פריסת תשלום נוסף.pdf'),
    kind: 'official',
  },
  btl_circulars_index: {
    title: 'BTL employer circulars index',
    url: 'https://www.btl.gov.il/Insurance/HozrimBituah/HozrimMasikim/Pages/default.aspx',
    kind: 'official',
  },
  btl_rates_page: {
    title: 'BTL rates page for employees',
    url: 'https://www.btl.gov.il/Insurance/Rates/Pages/%D7%9C%D7%A2%D7%95%D7%91%D7%93%D7%99%D7%9D%20%D7%A9%D7%9B%D7%99%D7%A8%D7%99%D7%9D.aspx',
    kind: 'official',
  },
  btl_minimum_wage_page: {
    title: 'BTL general data: minimum wage',
    url: 'https://www.btl.gov.il/Mediniyut/GeneralData/Pages/%D7%A9%D7%9B%D7%A8%20%D7%9E%D7%99%D7%A0%D7%99%D7%9E%D7%95%D7%9D.aspx',
    kind: 'official',
  },
  btl_average_wage_page: {
    title: 'BTL general data: average wage',
    url: 'https://www.btl.gov.il/Mediniyut/GeneralData/Pages/%D7%A9%D7%9B%D7%A8%20%D7%9E%D7%9E%D7%95%D7%A6%D7%A2.aspx',
    kind: 'official',
  },
  btl_retirement_age_1544: {
    title: "BTL general circular 1544 (12.1.2022): raising women's retirement age",
    url: 'https://www.btl.gov.il/benefits/HozrimGimlaot/Hozrim/%d7%97%d7%95%d7%96%d7%a8%20%d7%9b%d7%9c%d7%9c%d7%99%20%201544%20%d7%94%d7%a2%d7%9c%d7%90%d7%aa%20%d7%92%d7%99%d7%9c%20%d7%94%d7%a4%d7%a8%d7%99%d7%a9%d7%94%20%d7%9c%d7%a0%d7%a9%d7%99%d7%9d_.pdf',
    kind: 'official',
  },
  sick_pay_law: {
    title: 'Sick Pay Law, 1976 (חוק דמי מחלה), consolidated',
    url: 'https://www.btl.gov.il/Laws1/00_0098_000000.pdf',
    kind: 'official',
  },
  annual_leave_law: {
    title: 'Annual Leave Law, 1951 (חוק חופשה שנתית), section 3',
    url: 'https://www.nevo.co.il/law_html/law01/146_001.htm',
    kind: 'official',
  },
  pension_extension_order: {
    title: 'Extension order for comprehensive pension insurance (consolidated, י"פ 6302)',
    url: 'https://www.gov.il/BlobFolder/guide/labor-wage/he/workers-rights_working-conditions_pension_H096.pdf',
    kind: 'official',
  },
  section14_general_approval: {
    title: 'Severance Pay Law section 14: general approval (י"פ 4659)',
    url: 'https://www.gov.il/BlobFolder/policy/insurance-fund-instead-of-severance-pay/he/workers-rights_dismissal-and-termination-of-work_insurance-fund-instead-of-severance-pay_procedures_insurance-fund-instead-of-severance-pay.pdf',
    kind: 'official',
  },
  kz_tax_brackets: {
    title: 'Kol Zchut: income tax brackets',
    url: kz('מדרגות_מס_הכנסה'),
    kind: 'secondary',
  },
  kz_credit_points: {
    title: 'Kol Zchut: income tax credit points',
    url: kz('נקודות_זיכוי_ממס_הכנסה'),
    kind: 'secondary',
  },
  kz_children_under18: {
    title: 'Kol Zchut: credit points for a parent of a child up to 18',
    url: kz('נקודות_זיכוי_ממס_הכנסה_להורה_לילד_עד_גיל_18'),
    kind: 'secondary',
  },
  kz_new_immigrant: {
    title: 'Kol Zchut: credit points for new immigrants',
    url: kz('נקודות_זיכוי_ממס_הכנסה_לעולה_חדש'),
    kind: 'secondary',
  },
  kz_degree: {
    title: "Kol Zchut: credit points for a bachelor's degree",
    url: kz('נקודות_זיכוי_ממס_הכנסה_בגין_תואר_ראשון'),
    kind: 'secondary',
  },
  kz_45a: {
    title: 'Kol Zchut: 35% credit on employee pension deposits',
    url: kz('זיכוי_ממס_הכנסה_בגין_הפרשות_לביטוח_פנסיוני'),
    kind: 'secondary',
  },
  kz_employer_pension_exemption: {
    title: 'Kol Zchut: exemption on employer pension and disability-insurance deposits',
    url: kz('פטור_ממס_הכנסה_על_הפרשות_המעסיק_לביטוח_פנסיוני_ולביטוח_אובדן_כושר_עבודה'),
    kind: 'secondary',
  },
  kz_mandatory_pension: {
    title: 'Kol Zchut: mandatory pension insurance',
    url: kz('חובת_ביטוח_פנסיוני_לעובדים'),
    kind: 'secondary',
  },
  kz_havraa: { title: 'Kol Zchut: convalescence pay', url: kz('דמי_הבראה'), kind: 'secondary' },
  kz_havraa_reduction: {
    title: 'Kol Zchut: convalescence reduction and freeze 2024-2025',
    url: kz('הפחתה_והקפאה_של_דמי_הבראה_בשנים_2024-2025'),
    kind: 'secondary',
  },
  kz_minimum_wage: { title: 'Kol Zchut: minimum wage', url: kz('שכר_מינימום'), kind: 'secondary' },
  kz_youth_minimum_wage: {
    title: 'Kol Zchut: youth minimum wage',
    url: kz('שכר_מינימום_לנוער'),
    kind: 'secondary',
  },
  kz_annual_leave_5day: {
    title: 'Kol Zchut: annual leave days on a 5-day week',
    url: kz('חישוב_מספר_ימי_החופשה_השנתית_לעובדים_במקומות_עבודה_שבהם_מונהג_שבוע_עבודה_בן_5_ימים'),
    kind: 'secondary',
  },
  harel_ceilings_2025: {
    title: 'Harel: deposit ceilings for 2025 (pension, severance, training fund)',
    url: 'https://harel-group.co.il/long-term-savings/funding/information/DocLib/%D7%AA%D7%A7%D7%A8%D7%95%D7%AA%20%D7%94%D7%A4%D7%A7%D7%93%D7%94%20%D7%91%D7%A7%D7%95%D7%A4%D7%95%D7%AA%20%D7%94%D7%92%D7%9E%D7%9C%20%D7%95%D7%91%D7%A7%D7%A8%D7%A0%D7%95%D7%AA%20%D7%94%D7%A9%D7%AA%D7%9C%D7%9E%D7%95%D7%AA%202025.pdf',
    kind: 'secondary',
  },
  malam_btl_2026: {
    title: 'Malam Payroll: national insurance updates for 2026',
    url: 'https://www.malam-payroll.com/national-insurance-updates-for-2026/',
    kind: 'secondary',
  },
  shibolet_havraa_2026: {
    title: 'Shibolet: convalescence rate 2026, private sector',
    url: 'https://www.shibolet.com/%d7%a2%d7%93%d7%9b%d7%95%d7%9f-%d7%aa%d7%a2%d7%a8%d7%99%d7%a3-%d7%93%d7%9e%d7%99-%d7%94%d7%91%d7%a8%d7%90%d7%94-%d7%9c%d7%a9%d7%a0%d7%aa-2026-%d7%91%d7%9e%d7%92%d7%96%d7%a8-%d7%94%d7%a4%d7%a8%d7%98/',
    kind: 'secondary',
  },
  observed_payroll_software: {
    title:
      'Behaviour of the market-leading payroll software, reconstructed from a few hundred real payslips (not published by an authority)',
    url: 'https://github.com/Urigo/accounter-fullstack/tree/main/packages/israeli-payroll#how-payroll-software-applies-the-rules',
    kind: 'secondary',
  },
} as const satisfies Record<string, Source>;

export type SourceKey = keyof typeof SOURCES;
