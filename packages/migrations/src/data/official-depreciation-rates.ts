/*
 * The statutory depreciation rates of Israel, as rows of `depreciation_categories`.
 *
 * SOURCE AND ITS LIMITS. The rows were transcribed from the consolidated Hebrew text on Hebrew
 * Wikisource (he.wikisource.org), not from an official host:
 * - תקנות מס הכנסה (פחת), 1941, תוספת ב: the state of the text after its last listed amendment,
 *   ק"ת תשע"ח 2766 (2018).
 * - תקנות מס הכנסה (שיעור פחת למוניטין), התשס"ג-2003, ק"ת תשס"ג 1003.
 * Compare a rate with an official source (Reshumot, or the Tax Authority) before relying on it.
 *
 * WHAT IS LEFT OUT, on purpose:
 * - Items the schedule gives no rate for (their cost is deducted as an expense): temporary
 *   structures (I(5)), printing (III(2)ב), returnable containers (III(3)ד), safety lamps
 *   (III(3)ו(IV)), surgical instruments (III(3)יב(I)).
 * - Temporary orders whose period has ended: solar electricity (III(2)ה(II)), methanol blending
 *   (III(2)ו), natural gas fuelling (III(2)ז), and vehicles III(3)יא(IX) to (XIII).
 * - Rates set outside these two regulations: purchased software, leasehold improvements, the
 *   rates for industrial companies and hotels, know-how and patents, accelerated depreciation.
 * - The notes of the schedule on x-ray machines (III(3)ב(IV)), whose placement in the
 *   transcription is unclear. The rates of those items are clear and are included.
 *
 * HOW TO CORRECT A ROW. The rows reach a database through `upsertOfficialDepreciationCategories`,
 * which a migration calls. A deployed migration never runs again, so a correction is two steps:
 * edit the row here, and add a new migration that calls the same function. Never change a `key`:
 * it is how a database row is matched to its row here. A row dropped from this file stays in the
 * databases that already have it.
 *
 * CORRECTING A RATE CHANGES PAST REPORTS. Depreciation is computed from the category's current
 * rate, for every year. A corrected rate therefore changes the depreciation of years that were
 * already reported, locked ones included, for every business with an asset under that row (a row
 * that existed before the list and was adopted into it as well). The function refuses such a
 * change unless the migration names the key in `allowRateChangeOf`. Before naming one, find out
 * which businesses have assets under it and whether their past reports should change; if they
 * should not, add the corrected rate as a new row with a new key and leave the old one as it is.
 *
 * `name` is an English rendering for display; the Hebrew wording is the one that counts.
 * `assetClass` is a suggestion for the Form 6111 line the group is reported on, not law.
 */

export type DepreciationAssetClass =
  | 'BUILDINGS'
  | 'LEASEHOLD_IMPROVEMENTS'
  | 'MACHINERY_AND_EQUIPMENT'
  | 'VEHICLES'
  | 'COMPUTERS'
  | 'FURNITURE'
  | 'OTHER_FIXED'
  | 'GOODWILL'
  | 'PATENTS_AND_COPYRIGHTS'
  | 'OTHER_INTANGIBLE';

export const DEPRECIATION_ASSET_CLASSES = [
  'BUILDINGS',
  'LEASEHOLD_IMPROVEMENTS',
  'MACHINERY_AND_EQUIPMENT',
  'VEHICLES',
  'COMPUTERS',
  'FURNITURE',
  'OTHER_FIXED',
  'GOODWILL',
  'PATENTS_AND_COPYRIGHTS',
  'OTHER_INTANGIBLE',
] as const satisfies readonly DepreciationAssetClass[];

export type OfficialDepreciationCategory = {
  /** Stable identifier of the row; never changes once deployed */
  key: string;
  /** The citation, in Hebrew */
  legalReference: string;
  nameHe: string;
  name: string;
  /** Annual rate, in percent of the original cost */
  rate: number;
  assetClass: DepreciationAssetClass;
  notes: string | null;
};

type Item = {
  /** The item's own number inside its group, as printed: "(1)", "(IV)(ד)"; empty when unnumbered */
  n: string;
  /** Last part of the key */
  slug: string;
  he: string;
  en: string;
  rate: number;
  /** Overrides the group's class */
  cls?: DepreciationAssetClass;
  /** Overrides the group's notes */
  notes?: string;
};

type Group = {
  /** Where the group sits in the second schedule: "III(3)א" */
  ref: string;
  /** Middle part of the key */
  slug: string;
  /** The group's heading, put before each item's name; empty for none */
  he: string;
  en: string;
  cls: DepreciationAssetClass;
  notes?: string;
  items: Item[];
};

const REGULATIONS_1941 = 'תקנות מס הכנסה (פחת), 1941, תוספת ב';

const VEHICLE_NOTE =
  'Vehicle types and sub-types are those of regulation 271א(ד) of the Traffic Regulations, 1961.';
const AGRICULTURE_NOTE =
  'For assets the taxpayer was first entitled to depreciation on from tax year 1977.';
const PORTS_NOTE =
  'For assets used in port or railway activity that the Ports and Railways Authority holds, manages or operates.';

const SCHEDULE_B: Group[] = [
  {
    ref: 'I',
    slug: 'buildings',
    he: 'בנינים',
    en: 'Buildings',
    cls: 'BUILDINGS',
    notes: 'Double this rate for factory buildings, except offices, warehouses and staff housing.',
    items: [
      {
        n: '(1)',
        slug: 'stone-first-class',
        he: 'בניני־אבן איתנים ממדרגה ראשונה',
        en: 'first-class solid stone buildings',
        rate: 1.5,
      },
      {
        n: '(2)',
        slug: 'reinforced-concrete-first-class',
        he: 'בניני ביטון מזויין איתנים ממדרגה ראשונה',
        en: 'first-class solid reinforced concrete buildings',
        rate: 2,
      },
      {
        n: '(3)',
        slug: 'second-class',
        he: 'בנינים ממדרגה שניה שבנייתם איתנה פחות',
        en: 'second-class buildings of less solid construction',
        rate: 4,
      },
      {
        n: '(4)',
        slug: 'third-class',
        he: 'בנינים ממדרגה שלישית שבנייתם גרועה, אך אין אלה כוללים מבנים ארעיים בהחלט',
        en: 'third-class buildings of poor construction, not including purely temporary structures',
        rate: 6.5,
      },
    ],
  },
  {
    ref: 'II',
    slug: 'furniture',
    he: 'רהיטים ואבזרים',
    en: 'Furniture and fittings',
    cls: 'FURNITURE',
    items: [
      { n: '(1)', slug: 'general', he: 'כלליים', en: 'general', rate: 6 },
      {
        n: '(2)',
        slug: 'hotels',
        he: 'רהיטים ואבזרים המשמשים לבתי־מלון ולפנסיונים',
        en: 'used in hotels and boarding houses',
        rate: 9,
      },
      {
        n: '(3)',
        slug: 'cafes-restaurants',
        he: 'רהיטים בבתי קפה, מסעדות, מקומות שעשועים ציבוריים ומוסדות חסות למפגרים',
        en: 'in cafés, restaurants, places of public entertainment and care institutions',
        rate: 12,
      },
    ],
  },
  {
    ref: 'III',
    slug: 'machinery',
    he: 'מכונות וציוד',
    en: 'Machinery and equipment',
    cls: 'MACHINERY_AND_EQUIPMENT',
    items: [{ n: '(1)', slug: 'general', he: 'כלליים', en: 'general', rate: 7 }],
  },
  {
    ref: 'III(2)א',
    slug: 'machinery-industry-9',
    he: 'מכונות וציוד',
    en: 'Machinery and equipment',
    cls: 'MACHINERY_AND_EQUIPMENT',
    items: [
      { n: '(I)', slug: 'flour-mills', he: 'טחנות קמח', en: 'flour mills', rate: 9 },
      { n: '(II)', slug: 'rice-mills', he: 'טחנות אורז', en: 'rice mills', rate: 9 },
      { n: '(III)', slug: 'bone-mills', he: 'טחנות עצמות', en: 'bone mills', rate: 9 },
      { n: '(IV)', slug: 'distilleries', he: 'בתי זקוק', en: 'distilleries', rate: 9 },
      { n: '(V)', slug: 'ice-factories', he: 'בתי חרושת לקרח', en: 'ice factories', rate: 9 },
      {
        n: '(VI)',
        slug: 'soda-gas-factories',
        he: 'בתי חרושת לייצור גז למי־סודה',
        en: 'factories making gas for soda water',
        rate: 9,
      },
      {
        n: '(VII)',
        slug: 'match-factories',
        he: 'בתי חרושת לגפרורים',
        en: 'match factories',
        rate: 9,
      },
      {
        n: '(VIII)',
        slug: 'shoe-leather-factories',
        he: 'בתי חרושת לנעלים ולסחורות עור',
        en: 'shoe and leather goods factories',
        rate: 9,
      },
      {
        n: '(IX)',
        slug: 'starch-factories',
        he: 'בתי חרושת לעמילן',
        en: 'starch factories',
        rate: 9,
      },
      {
        n: '(X)',
        slug: 'citrus-canning-factories',
        he: 'בתי חרושת לתעשיית שימורי פרי הדר',
        en: 'citrus fruit canning factories',
        rate: 9,
      },
    ],
  },
  {
    ref: 'III(2)ב',
    slug: 'machinery-industry-10',
    he: 'מכונות וציוד',
    en: 'Machinery and equipment',
    cls: 'MACHINERY_AND_EQUIPMENT',
    items: [
      { n: '(I)', slug: 'paper-mills', he: 'בתי חרושת לניר', en: 'paper mills', rate: 10 },
      {
        n: '(II)',
        slug: 'straw-reed-factories',
        he: 'בתי חרושת לקני קש',
        en: 'straw reed factories',
        rate: 10,
      },
      {
        n: '(III)',
        slug: 'shipbuilding-engineering',
        he: 'מפעלי בנין אניות ומפעלי הנדסה',
        en: 'shipbuilding and engineering works',
        rate: 10,
      },
      {
        n: '(IV)',
        slug: 'iron-brass-foundries',
        he: 'בתי יציקה לברזל ולפליז',
        en: 'iron and brass foundries',
        rate: 10,
      },
      {
        n: '(V)',
        slug: 'aluminium-factories',
        he: 'בתי חרושת לאלומיניום',
        en: 'aluminium factories',
        rate: 10,
      },
      {
        n: '(VI)',
        slug: 'electrical-engineering',
        he: 'מפעלי הנדסה חשמליים',
        en: 'electrical engineering works',
        rate: 10,
      },
      {
        n: '(VII)',
        slug: 'car-engine-repair',
        he: 'מפעלי תקון מכוניות ומנועים',
        en: 'car and engine repair works',
        rate: 10,
      },
      {
        n: '(VIII)',
        slug: 'galvanising',
        he: 'מפעלי גילוון',
        en: 'galvanising works',
        rate: 10,
      },
      {
        n: '(IX)',
        slug: 'oil-extraction',
        he: 'בתי חרושת למיצוי שמנים',
        en: 'oil extraction factories',
        rate: 10,
      },
      { n: '(X)', slug: 'chemical-works', he: 'מפעלים כימיים', en: 'chemical works', rate: 10 },
      {
        n: '(XI)',
        slug: 'soap-candle-works',
        he: 'מפעלים למעשה הסבון והנרות',
        en: 'soap and candle works',
        rate: 10,
      },
      { n: '(XII)', slug: 'lime-works', he: 'מפעלי סיד', en: 'lime works', rate: 10 },
      { n: '(XIII)', slug: 'sawmills', he: 'מנסרות', en: 'sawmills', rate: 10 },
      {
        n: '',
        slug: 'tin-box-works',
        he: 'מפעלי תעשית פחים וקופסאות',
        en: 'tin and box making works',
        rate: 10,
      },
      {
        n: '',
        slug: 'spinning-weaving',
        he: 'מכונות טוויה ואריגה',
        en: 'spinning and weaving machines',
        rate: 10,
      },
      {
        n: '',
        slug: 'cement-works-kilns',
        he: 'מפעלי מלט המשתמשים בכבשנים',
        en: 'cement works that use kilns',
        rate: 10,
      },
      {
        n: '',
        slug: 'hydraulic-presses',
        he: 'מכבשים הידרוליים',
        en: 'hydraulic presses',
        rate: 10,
      },
      { n: '', slug: 'brick-making', he: 'תעשית לבנים', en: 'brick making', rate: 10 },
      { n: '', slug: 'floor-tile-making', he: 'תעשית מרצפות', en: 'floor tile making', rate: 10 },
      {
        n: '',
        slug: 'optical-instruments',
        he: 'תעשית מכשירים אופטיים',
        en: 'optical instruments industry',
        rate: 10,
      },
      {
        n: '',
        slug: 'cement-pipes',
        he: 'תעשית צנורות מלט',
        en: 'cement pipe industry',
        rate: 10,
      },
      {
        n: '',
        slug: 'glass-vacuum-tubes',
        he: 'תעשית זכוכית ותעשית אבובי־וואקואום ואגסי־וואקואום',
        en: 'glass industry and vacuum tube and bulb industry',
        rate: 10,
      },
      { n: '', slug: 'telephone-works', he: 'מפעלי טלפון', en: 'telephone works', rate: 10 },
      {
        n: '',
        slug: 'wire-nail-factories',
        he: 'בתי חרושת לחוטי־ברזל ומסמרים',
        en: 'wire and nail factories',
        rate: 10,
      },
      {
        n: '',
        slug: 'iron-steel-industry',
        he: 'תעשיית ברזל ופלדה',
        en: 'iron and steel industry',
        rate: 10,
      },
      { n: '', slug: 'tanneries', he: 'בתי בורסקי', en: 'tanneries', rate: 10 },
      { n: '', slug: 'battery-industry', he: 'תעשית סוללות', en: 'battery industry', rate: 10 },
    ],
  },
  {
    ref: 'III(2)',
    slug: 'machinery-special',
    he: '',
    en: '',
    cls: 'MACHINERY_AND_EQUIPMENT',
    items: [
      {
        n: 'ג',
        slug: 'lpg-cylinders',
        he: 'מיכלי גז Liquid Petroleum Gas Cylinder',
        en: 'Liquid petroleum gas cylinders',
        rate: 7,
      },
      {
        n: 'ד',
        slug: 'espresso-machines',
        he: 'מכונות אספרסו להכנת קפה',
        en: 'Espresso coffee machines',
        rate: 20,
      },
      {
        n: 'ה(I)',
        slug: 'solar-water-heating',
        he: 'מיתקן לחימום מים באמצעות אנרגיית השמש',
        en: 'Solar water heating installation',
        rate: 25,
      },
    ],
  },
  {
    ref: 'III(3)א',
    slug: 'salt-works',
    he: 'מפעלי מלח',
    en: 'Salt works',
    cls: 'OTHER_FIXED',
    items: [
      {
        n: '(I)',
        slug: 'machinery-rolling-stock',
        he: 'מכונות, מיסדר, קטרים, קרונות וניד',
        en: 'machinery, plant, locomotives, wagons and rolling stock',
        rate: 15,
        cls: 'MACHINERY_AND_EQUIPMENT',
      },
      {
        n: '(II)',
        slug: 'barges-floating-machinery',
        he: 'ספינות־משא ומכונות צפות',
        en: 'cargo boats and floating machinery',
        rate: 10,
      },
      {
        n: '(III)',
        slug: 'workshop-machinery',
        he: 'כל המכונות והמכשירים הכלליים המשמשים כבתי מלאכה לתיקון מכונות',
        en: 'all general machinery and tools used as machine repair workshops',
        rate: 10,
        cls: 'MACHINERY_AND_EQUIPMENT',
      },
      {
        n: '(IV)',
        slug: 'pools-channels-masonry',
        he: 'ברכות, תאי־ריכוז, אגני מלח, תעלות הובלה, מעגנים, אם הם בנויים אבן, מלט מזויין, אספלט או בחמרים דומים',
        en: 'pools, concentration cells, salt pans, conveying channels and moorings built of stone, reinforced cement, asphalt or similar materials',
        rate: 6,
      },
      {
        n: '(V)',
        slug: 'quays-steel',
        he: 'מעגנים, רציפים ומזחים הבנויים לגמרם או בעיקרם מפלדה',
        en: 'moorings, quays and jetties built wholly or mainly of steel',
        rate: 7.5,
      },
      {
        n: '(VI)',
        slug: 'quays-wood',
        he: 'מעגנים, רציפים ומזחים הבנויים לגמרם או בעיקרם מעץ',
        en: 'moorings, quays and jetties built wholly or mainly of wood',
        rate: 12,
      },
      {
        n: '(VII)',
        slug: 'brine-pipes',
        he: 'צנורות להובלת מי־מלח אם הם בנויים בטון מזויין, אספלט או בחמרים דומים',
        en: 'brine pipes built of reinforced concrete, asphalt or similar materials',
        rate: 12,
      },
    ],
  },
  {
    ref: 'III(3)ב',
    slug: 'electrical-machinery',
    he: 'מכונות חשמל',
    en: 'Electrical machinery',
    cls: 'MACHINERY_AND_EQUIPMENT',
    items: [
      { n: '(I)', slug: 'batteries', he: 'סוללות', en: 'batteries', rate: 10 },
      {
        n: '(II)',
        slug: 'underground-cables',
        he: 'כבלים וחוטים מתחת לאדמה',
        en: 'underground cables and wires',
        rate: 3,
      },
      {
        n: '(III)',
        slug: 'overhead-cables',
        he: 'כבלים וחוטים מעל לאדמה',
        en: 'overhead cables and wires',
        rate: 5,
      },
      {
        n: '(IV)(א)',
        slug: 'xray-diagnosis',
        he: 'מכונות לקרני רנטגן ומכונות לריפוי חשמלי ואביזריהם - דיגנוזה',
        en: 'X-ray and electrotherapy machines and accessories: diagnosis',
        rate: 10,
      },
      {
        n: '(IV)(ב)',
        slug: 'xray-shock-apparatus',
        he: 'מכונות לקרני רנטגן ומכונות לריפוי חשמלי ואביזריהם - מכשירי זעזוע',
        en: 'X-ray and electrotherapy machines and accessories: shock apparatus',
        rate: 10,
      },
      {
        n: '(IV)(ג)',
        slug: 'xray-tubes',
        he: 'מכונות לקרני רנטגן ומכונות לריפוי חשמלי ואביזריהם - צנורות',
        en: 'X-ray and electrotherapy machines and accessories: tubes',
        rate: 15,
      },
      {
        n: '(IV)(ד)',
        slug: 'computed-tomography',
        he: 'מכונות לקרני רנטגן ומכונות לריפוי חשמלי ואביזריהם - טומוגרפיה ממוחשבת (C.T.)',
        en: 'X-ray and electrotherapy machines and accessories: computed tomography (CT)',
        rate: 20,
      },
      {
        n: '(IV)(ה)',
        slug: 'dental-chair',
        he: 'מכונות לקרני רנטגן ומכונות לריפוי חשמלי ואביזריהם - כסא דנטלי לרופא שיניים',
        en: "X-ray and electrotherapy machines and accessories: dentist's chair",
        rate: 10,
      },
      { n: '(V)', slug: 'other', he: 'מכונות אחרות', en: 'other machines', rate: 7 },
    ],
  },
  {
    ref: 'III(3)ג',
    slug: 'electricity-supply',
    he: 'מפעלים להספקת חשמל',
    en: 'Electricity supply undertakings',
    cls: 'MACHINERY_AND_EQUIPMENT',
    items: [
      {
        n: '(I)',
        slug: 'supply-apparatus',
        he: 'מכשירים להספקת חשמל, מכונות, דודים',
        en: 'electricity supply apparatus, machinery and boilers',
        rate: 7,
      },
      {
        n: '(II)',
        slug: 'hydro-electric',
        he: 'מפעלים הידרו־חשמליים, מפעלים הידרוליים, צנורות, סכרים וכבלים',
        en: 'hydro-electric works, hydraulic works, pipes, dams and cables',
        rate: 3,
        cls: 'OTHER_FIXED',
      },
    ],
  },
  {
    ref: 'III(3)ד',
    slug: 'mineral-oil',
    he: 'מפעלי שמן מינרלי',
    en: 'Mineral oil undertakings',
    cls: 'MACHINERY_AND_EQUIPMENT',
    items: [
      {
        n: 'בתי זיקוק ומפעלי שדה (I)',
        slug: 'refinery-boilers',
        he: 'בתי זיקוק ומפעלי שדה - דודים',
        en: 'refineries and field works: boilers',
        rate: 7,
      },
      {
        n: 'בתי זיקוק ומפעלי שדה (II)',
        slug: 'refinery-engines',
        he: 'בתי זיקוק ומפעלי שדה - מניעים',
        en: 'refineries and field works: engines',
        rate: 7,
      },
      {
        n: 'בתי זיקוק ומפעלי שדה (III)',
        slug: 'refinery-distillation',
        he: 'בתי זיקוק ומפעלי שדה - מכונות זיקוק',
        en: 'refineries and field works: refining machinery',
        rate: 7,
      },
      {
        n: 'בתי זיקוק ומפעלי שדה (IV)',
        slug: 'refinery-storage-tanks',
        he: 'בתי זיקוק ומפעלי שדה - ברכות אצירה',
        en: 'refineries and field works: storage tanks',
        rate: 7,
      },
      {
        n: 'בתי זיקוק ומפעלי שדה (V)',
        slug: 'refinery-pipes',
        he: 'בתי זיקוק ומפעלי שדה - צנורות',
        en: 'refineries and field works: pipes',
        rate: 5,
      },
      {
        n: 'בתי זיקוק ומפעלי שדה (VI)',
        slug: 'refinery-portable-drilling',
        he: 'בתי זיקוק ומפעלי שדה - דודים מטלטלים, כלי קדוח, ברכות, ציוד וכו׳',
        en: 'refineries and field works: portable boilers, drilling tools, tanks, equipment and the like',
        rate: 20,
      },
      {
        n: 'חלוקה (II)',
        slug: 'distribution-roadside-pumps',
        he: 'חלוקה - משאבות בצדי הדרכים לרבות ברכות שמתחת לקרקע ואבזרים',
        en: 'distribution: roadside pumps, including underground tanks and fittings',
        rate: 10,
      },
    ],
  },
  {
    ref: 'III(3)ה',
    slug: 'ships-containers',
    he: 'אניות, סירות ומכולות',
    en: 'Ships, boats and containers',
    cls: 'OTHER_FIXED',
    items: [
      { n: '(I)', slug: 'ships-boats', he: 'אניות וסירות', en: 'ships and boats', rate: 7.5 },
      {
        n: '(II)',
        slug: 'aluminium-containers',
        he: 'מכולות מאלומיניום',
        en: 'aluminium containers',
        rate: 7,
      },
      {
        n: '(III)',
        slug: 'iron-containers',
        he: 'מכולות מברזל',
        en: 'iron containers',
        rate: 15,
      },
      {
        n: '(IV)',
        slug: 'international-ships',
        he: 'אניות שעיקר שימושן הובלה ממדינה אחת למדינה אחרת',
        en: 'ships used mainly for carriage from one country to another',
        rate: 10,
      },
    ],
  },
  {
    ref: 'III(3)ו',
    slug: 'mines-quarries',
    he: 'מכרות ומחצבות',
    en: 'Mines and quarries',
    cls: 'MACHINERY_AND_EQUIPMENT',
    items: [
      {
        n: '(I)(א)',
        slug: 'machinery',
        he: 'מכונות שמעל לפני הקרקע ומכונות שמתחת לפני הקרקע (פרט למכונות חשמל)',
        en: 'machinery above and below ground (except electrical machinery)',
        rate: 7,
      },
      { n: '(I)(ב)', slug: 'boilers', he: 'דודים', en: 'boilers', rate: 7 },
      {
        n: '(II)',
        slug: 'shafts-inclines',
        he: 'מחפורות ושיפועים',
        en: 'shafts and inclines',
        rate: 7,
        cls: 'OTHER_FIXED',
      },
      {
        n: '(III)',
        slug: 'portable-underground-machinery',
        he: 'מכונות תת־קרקעיות מיטלטלות',
        en: 'portable underground machinery',
        rate: 20,
      },
      {
        n: '(V)',
        slug: 'tramways-haulage',
        he: 'חשמליות ומכונות ומפעלים להעברה',
        en: 'tramways and haulage machinery and plant',
        rate: 7,
      },
    ],
  },
  {
    ref: 'III(3)ז',
    slug: 'aircraft',
    he: 'אוירונים',
    en: 'Aircraft',
    cls: 'OTHER_FIXED',
    items: [
      { n: '(I)', slug: 'aeroplanes', he: 'מטוסים', en: 'aeroplanes', rate: 30 },
      { n: '(II)', slug: 'engines', he: 'מכונות אוירונים', en: 'aircraft engines', rate: 40 },
      {
        n: '(III)',
        slug: 'aerial-photography',
        he: 'מכונות לצלום מן האויר',
        en: 'aerial photography machines',
        rate: 25,
        cls: 'MACHINERY_AND_EQUIPMENT',
      },
    ],
  },
  {
    ref: 'III(3)ח',
    slug: 'water-supply',
    he: 'הספקת מים, מפעלים ושירותים להשקאה, למעט אלה המשמשים בחקלאות',
    en: 'Water supply and irrigation works, other than agricultural',
    cls: 'OTHER_FIXED',
    items: [
      {
        n: '(I)',
        slug: 'boreholes-solid-rock',
        he: 'קדיחות ובארות בשכבת סלע מוצק או טוחות במלט',
        en: 'boreholes and wells in solid rock or lined with cement',
        rate: 2,
      },
      {
        n: '(II)',
        slug: 'wells-soft-stone',
        he: 'בארות בשכבת אבן רכה',
        en: 'wells in soft stone',
        rate: 8,
      },
      {
        n: '(III)',
        slug: 'wells-sand-filters',
        he: 'בארות עם מסננים בשכבות חול',
        en: 'wells with filters in sand layers',
        rate: 15,
      },
      {
        n: '(IV)',
        slug: 'borehole-pumps',
        he: 'משאבות קידוח',
        en: 'borehole pumps',
        rate: 10,
        cls: 'MACHINERY_AND_EQUIPMENT',
      },
      {
        n: '(V)',
        slug: 'other-pumps',
        he: 'משאבות אחרות',
        en: 'other pumps',
        rate: 7,
        cls: 'MACHINERY_AND_EQUIPMENT',
      },
      {
        n: '(VI)',
        slug: 'concrete-water-tower',
        he: 'מגדל מים מבטון מזויין',
        en: 'reinforced concrete water tower',
        rate: 4,
      },
      {
        n: '(VII)',
        slug: 'concrete-reservoirs',
        he: 'ברכות בטון מזוין',
        en: 'reinforced concrete reservoirs',
        rate: 4,
      },
      { n: '(VIII)', slug: 'steel-pipes', he: 'צנורות פלדה', en: 'steel pipes', rate: 5 },
      {
        n: '(IX)',
        slug: 'concrete-pipes-channels',
        he: 'צנורות ותעלות מבטון',
        en: 'concrete pipes and channels',
        rate: 4,
      },
    ],
  },
  {
    ref: 'III(3)ט',
    slug: 'refrigeration-and-other',
    he: 'מפעלי קירור, מקררים, וכו׳',
    en: 'Refrigeration plants, refrigerators and the like',
    cls: 'MACHINERY_AND_EQUIPMENT',
    items: [
      {
        n: '(I)',
        slug: 'air-compressors',
        he: 'דוחסי אויר ומכונות לדחיסת אויר',
        en: 'air compressors and air compression machinery',
        rate: 10,
      },
      {
        n: '(II)',
        slug: 'electroplating-welding',
        he: 'מכונות לצפוי־חשמלי ולהלחמה חשמלית',
        en: 'electroplating and electric welding machines',
        rate: 10,
      },
      {
        n: '(III)',
        slug: 'air-conditioning',
        he: 'מכונות למיזוג האויר',
        en: 'air conditioning machines',
        rate: 10,
      },
      {
        n: '(IV)',
        slug: 'building-contractors',
        he: 'מכונות וציוד של קבלני בנין',
        en: "building contractors' machinery and equipment",
        rate: 15,
      },
      {
        n: '(V)',
        slug: 'concrete-pipe-moulds',
        he: 'דפוסים שמשתמשים בהם בתעשית צנורות ביטון',
        en: 'moulds used in making concrete pipes',
        rate: 10,
      },
      {
        n: '(VI)',
        slug: 'cinema-projection',
        he: 'ציוד זרקורים המשמשים להצגת סרטי ראינוע',
        en: 'projector equipment used for showing cinema films',
        rate: 10,
      },
    ],
  },
  {
    ref: 'III(3)יא',
    slug: 'vehicles',
    he: 'מכוניות',
    en: 'Vehicles',
    cls: 'VEHICLES',
    notes: VEHICLE_NOTE,
    items: [
      {
        n: '(I)',
        slug: 'taxi',
        he: 'רכב מסוג M שסיווג המשנה שלו הוא מונית',
        en: 'type M vehicle whose sub-type is a taxi',
        rate: 25,
      },
      {
        n: '(II)',
        slug: 'driving-instruction',
        he: 'רכב מסוג M, N, O, L או T, שצוין ברישיון הרכב שלו כרכב להוראת נהיגה',
        en: 'type M, N, O, L or T vehicle licensed as a driving instruction vehicle',
        rate: 25,
      },
      {
        n: '(III)',
        slug: 'public-bus-tour-desert',
        he: 'רכב מסוג M שסיווג המשנה שלו הוא אוטובוס ציבורי, רכב סיור או רכב מדברי',
        en: 'type M vehicle whose sub-type is a public bus, a tour vehicle or a desert vehicle',
        rate: 20,
      },
      {
        n: '(IV)',
        slug: 'rental',
        he: 'רכב שסיווגו M1 או N1, שצוין ברישיון הרכב שלו "להשכרה", למעט רכב המפורט בפסקה (VIII)',
        en: 'M1 or N1 vehicle licensed "for rental", except a vehicle of paragraph (VIII)',
        rate: 20,
      },
      {
        n: '(V)',
        slug: 'hybrid-n2-n3',
        he: 'רכב שסיווגו N2 או N3, שצוין ברישיון הרכב שלו כרכב משולב מנוע (hybrid)',
        en: 'N2 or N3 vehicle licensed as a hybrid',
        rate: 25,
      },
      {
        n: '(VI)',
        slug: 'm1-n1-l-o',
        he: 'רכב שסיווגו M1, N1, L או O, למעט רכב המפורט בפסקאות (I) עד (IV) ו־(VIII)',
        en: 'M1, N1, L or O vehicle (private car, light commercial vehicle, motorcycle, trailer), except a vehicle of paragraphs (I) to (IV) and (VIII)',
        rate: 15,
      },
      {
        n: '(VII)',
        slug: 'm2-m3-n2-n3-t',
        he: 'רכב שסיווגו M2, M3, N2, N3 או רכב מסוג T, למעט רכב המפורט בפסקאות (I) עד (III) ו־(V)',
        en: 'M2, M3, N2 or N3 vehicle or a type T vehicle (bus, truck, tractor), except a vehicle of paragraphs (I) to (III) and (V)',
        rate: 20,
      },
      {
        n: '(VIII)',
        slug: 'rental-leasing',
        he: 'רכב שסיווגו M1 או N1, שצוין ברישיון הרכב שלו כרכב "השכרה/החכרה"',
        en: 'M1 or N1 vehicle licensed as a "rental/leasing" vehicle',
        rate: 16,
      },
    ],
  },
  {
    ref: 'III(3)יב',
    slug: 'instruments',
    he: '',
    en: '',
    cls: 'MACHINERY_AND_EQUIPMENT',
    items: [
      {
        n: '(II)',
        slug: 'radio-equipment',
        he: 'מכשירים, ציוד ואבזרים של רדיו',
        en: 'Radio apparatus, equipment and accessories',
        rate: 20,
      },
      {
        n: '(III)',
        slug: 'minilabs',
        he: 'מיני מעבדה לפיתוח תמונות Minilabs',
        en: 'Photo developing minilabs',
        rate: 10,
      },
    ],
  },
  {
    ref: 'III(3)יג',
    slug: 'railway-sidings',
    he: 'שלוחות רכבת',
    en: 'Railway sidings',
    cls: 'OTHER_FIXED',
    items: [
      {
        n: '(I)',
        slug: 'earthworks',
        he: 'חפירות, יישור, סוללות, מנהרות וכיוצא באלה',
        en: 'excavations, levelling, embankments, tunnels and the like',
        rate: 2,
      },
      {
        n: '(II)',
        slug: 'rails',
        he: 'פסים ויתר האביזרים',
        en: 'rails and other fittings',
        rate: 6.5,
      },
    ],
  },
  {
    ref: 'III(3)יד',
    slug: 'electronics',
    he: 'אלקטרוניקה',
    en: 'Electronics',
    cls: 'COMPUTERS',
    items: [
      {
        n: '(1)',
        slug: 'electronic-equipment',
        he: 'ציוד אלקטרוני וציוד ממוחשב',
        en: 'electronic equipment and computerised equipment',
        rate: 15,
        cls: 'MACHINERY_AND_EQUIPMENT',
      },
      {
        n: '(2)(א)',
        slug: 'personal-computers',
        he: 'מחשבים אישיים',
        en: 'personal computers',
        rate: 33,
        notes:
          'Computers: computers, or several units used together as computers, that run on a recognised operating system and are meant for various applications, and the peripheral equipment connected to them.',
      },
      {
        n: '(2)(ב)',
        slug: 'other-computers',
        he: 'מחשבים אחרים',
        en: 'other computers',
        rate: 25,
        notes:
          'Computers: computers, or several units used together as computers, that run on a recognised operating system and are meant for various applications, and the peripheral equipment connected to them.',
      },
    ],
  },
  {
    ref: 'III(3)',
    slug: 'laundries',
    he: '',
    en: '',
    cls: 'MACHINERY_AND_EQUIPMENT',
    items: [
      { n: 'טו', slug: 'steam-laundries', he: 'מכבסות קיטור', en: 'Steam laundries', rate: 10 },
    ],
  },
  {
    ref: 'IV א',
    slug: 'plantations',
    he: 'חקלאות - מטעים',
    en: 'Agriculture, plantations',
    cls: 'OTHER_FIXED',
    notes: AGRICULTURE_NOTE,
    items: [
      { n: '(1)', slug: 'avocado', he: 'אבוקדו', en: 'avocado', rate: 15 },
      { n: '(2)', slug: 'bananas', he: 'בננות', en: 'bananas', rate: 20 },
      { n: '(3)', slug: 'guavas', he: 'גויאבות', en: 'guavas', rate: 15 },
      { n: '(4)', slug: 'citrus', he: 'הדרים', en: 'citrus', rate: 15 },
      {
        n: '(5)',
        slug: 'olives-unirrigated',
        he: 'זיתים (בעל)',
        en: 'olives (unirrigated)',
        rate: 6.6667,
      },
      {
        n: '(6)',
        slug: 'olives-irrigated',
        he: 'זיתים (שלחין)',
        en: 'olives (irrigated)',
        rate: 15,
      },
      { n: '(7)', slug: 'carobs', he: 'חרובים', en: 'carobs', rate: 6.6667 },
      {
        n: '(8)',
        slug: 'deciduous-fruit-trees',
        he: 'עצי פרי נשירים',
        en: 'deciduous fruit trees',
        rate: 15,
      },
      {
        n: '(9)',
        slug: 'grapes-unirrigated',
        he: 'ענבי בעל',
        en: 'grapes (unirrigated)',
        rate: 15,
      },
      {
        n: '(10)',
        slug: 'grapes-irrigated',
        he: 'ענבי שלחין',
        en: 'grapes (irrigated)',
        rate: 15,
      },
      { n: '(11)', slug: 'pomegranates', he: 'רימונים', en: 'pomegranates', rate: 15 },
      { n: '(12)', slug: 'loquat', he: 'שסק', en: 'loquat', rate: 15 },
      { n: '(13)', slug: 'figs', he: 'תאנים', en: 'figs', rate: 6.6667 },
      { n: '(14)', slug: 'dates', he: 'תמרים', en: 'dates', rate: 6.6667 },
    ],
  },
  {
    ref: 'IV ב',
    slug: 'agricultural-irrigation',
    he: 'חקלאות - רשת השקיה המשמשת לחקלאות',
    en: 'Agriculture, irrigation network',
    cls: 'OTHER_FIXED',
    notes: AGRICULTURE_NOTE,
    items: [
      {
        n: '(1)',
        slug: 'well-sand-filter',
        he: 'באר עם מסנן בשכבת חול',
        en: 'well with a filter in a sand layer',
        rate: 20,
      },
      { n: '(2)', slug: 'other-wells', he: 'בארות אחרות', en: 'other wells', rate: 10 },
      {
        n: '(3)',
        slug: 'lower-network',
        he: 'רשת השקייה תחתונה (ראשית)',
        en: 'lower (main) irrigation network',
        rate: 10,
      },
      {
        n: '(4)',
        slug: 'upper-network-plastic',
        he: 'רשת השקייה עליונה קבועה מצנרת פלסטית',
        en: 'fixed upper irrigation network of plastic piping',
        rate: 20,
      },
      {
        n: '(5)',
        slug: 'upper-network-other',
        he: 'רשת השקייה עליונה אחרת',
        en: 'other upper irrigation network',
        rate: 15,
      },
    ],
  },
  {
    ref: 'IV',
    slug: 'agriculture',
    he: 'חקלאות',
    en: 'Agriculture',
    cls: 'MACHINERY_AND_EQUIPMENT',
    notes: AGRICULTURE_NOTE,
    items: [
      {
        n: 'ג',
        slug: 'greenhouse',
        he: 'חממה (כולל מבנה, מתקנים, ציוד וכלים)',
        en: 'greenhouse (including structure, installations, equipment and tools)',
        rate: 25,
        cls: 'OTHER_FIXED',
      },
      {
        n: 'ד',
        slug: 'buildings',
        he: 'מבנים המשמשים לחקלאות (למעט חממה)',
        en: 'buildings used for agriculture (except a greenhouse)',
        rate: 12.5,
        cls: 'BUILDINGS',
      },
      {
        n: 'ה',
        slug: 'tractors',
        he: 'טרקטורים ומכונות בעלות הנעה עצמית',
        en: 'tractors and self-propelled machines',
        rate: 20,
      },
      {
        n: 'ו',
        slug: 'other-tools',
        he: 'כלים וציוד אחרים המשמשים לחקלאות',
        en: 'other tools and equipment used for agriculture',
        rate: 20,
      },
      {
        n: 'ז(1)',
        slug: 'donkey',
        he: 'בעלי חיים - חמור',
        en: 'animals: donkey',
        rate: 10,
        cls: 'OTHER_FIXED',
      },
      {
        n: 'ז(2)',
        slug: 'horse',
        he: 'בעלי חיים - סוס',
        en: 'animals: horse',
        rate: 8.5,
        cls: 'OTHER_FIXED',
      },
      {
        n: 'ז(3)',
        slug: 'mule',
        he: 'בעלי חיים - פרד',
        en: 'animals: mule',
        rate: 5,
        cls: 'OTHER_FIXED',
      },
    ],
  },
  {
    ref: 'V',
    slug: 'books-tapes',
    he: 'ספרים וקלטות',
    en: 'Books and tapes',
    cls: 'OTHER_FIXED',
    items: [
      {
        n: '(1)',
        slug: 'professional-literature',
        he: 'ספרות מקצועית',
        en: 'professional literature',
        rate: 15,
      },
      {
        n: '(2)',
        slug: 'video-tapes',
        he: 'קלטות וידאו מוקלטות בבעלות (ללא רכישת זכויות)',
        en: 'owned recorded video tapes (without purchase of rights)',
        rate: 25,
      },
    ],
  },
  {
    ref: 'VI',
    slug: 'ports-railways',
    he: 'נמלים ורכבות שבהפעלת רשות הנמלים והרכבות',
    en: 'Ports and railways of the Ports and Railways Authority',
    cls: 'OTHER_FIXED',
    notes: PORTS_NOTE,
    items: [
      {
        n: '(1)',
        slug: 'port-infrastructure',
        he: 'תשתיות נמל, מבנים ימיים ומבנים יבשתיים שאינם מבטון',
        en: 'port infrastructure, marine structures and land structures not of concrete',
        rate: 5,
      },
      { n: '(2)', slug: 'breakwaters', he: 'שוברי גלים', en: 'breakwaters', rate: 6 },
      {
        n: '(3)',
        slug: 'concrete-land-structures',
        he: 'מבנים יבשתיים מבטון, תחנות מיתוג ותחנות שאיבה',
        en: 'concrete land structures, switching stations and pumping stations',
        rate: 3,
        cls: 'BUILDINGS',
      },
      { n: '(4)', slug: 'vessels', he: 'כלי שיט ימיים', en: 'sea vessels', rate: 7.5 },
      {
        n: '(5)',
        slug: 'port-working-tools',
        he: 'כלי עבודה נמליים',
        en: 'port working tools',
        rate: 10,
        cls: 'MACHINERY_AND_EQUIPMENT',
      },
      {
        n: '(6)',
        slug: 'tractors-trailers',
        he: 'טרקטורים, צמ״ה ונגררי נמל',
        en: 'tractors, heavy engineering equipment and port trailers',
        rate: 20,
        cls: 'MACHINERY_AND_EQUIPMENT',
      },
      {
        n: '(7)',
        slug: 'lifting-equipment',
        he: 'ציוד הרמה נמלי (מנופים ועגורנים)',
        en: 'port lifting equipment (hoists and cranes)',
        rate: 8,
        cls: 'MACHINERY_AND_EQUIPMENT',
      },
      {
        n: '(8)',
        slug: 'switching-station-equipment',
        he: 'ציוד תחנות מיתוג',
        en: 'switching station equipment',
        rate: 10,
        cls: 'MACHINERY_AND_EQUIPMENT',
      },
      {
        n: '(9)',
        slug: 'other-equipment',
        he: 'ציוד אחר',
        en: 'other equipment',
        rate: 7,
        cls: 'MACHINERY_AND_EQUIPMENT',
      },
    ],
  },
  {
    ref: 'VII',
    slug: 'airports',
    he: 'שירות תעופה שבהפעלת רשות שדות התעופה',
    en: 'Aviation services of the Airports Authority',
    cls: 'OTHER_FIXED',
    items: [
      {
        n: '(1)',
        slug: 'runways-until-1996',
        he: 'מסלולי נחיתה והמראה של כלי טיס שהוצאות בשל הקמתם הוצאו עד ליום 31 בדצמבר 1996',
        en: 'aircraft runways whose construction costs were incurred up to 31 December 1996',
        rate: 7,
      },
      {
        n: '(2)',
        slug: 'runways-after-1996',
        he: 'מסלולים שהוצאות בשל הקמתם הוצאו לאחר יום 31 בדצמבר 1996',
        en: 'aircraft runways whose construction costs were incurred after 31 December 1996',
        rate: 5,
      },
    ],
  },
];

function joinName(heading: string, item: string, separator: string): string {
  return heading ? `${heading}${separator}${item}` : item;
}

function scheduleRows(): OfficialDepreciationCategory[] {
  return SCHEDULE_B.flatMap(group =>
    group.items.map(item => ({
      key: `il-1941-b-${group.slug}-${item.slug}`,
      legalReference: `${REGULATIONS_1941}, פרט ${group.ref}${item.n ? ` ${item.n}` : ''}`,
      nameHe: joinName(group.he, item.he, ' - '),
      name: joinName(group.en, item.en, ': '),
      rate: item.rate,
      assetClass: item.cls ?? group.cls,
      notes: item.notes ?? group.notes ?? null,
    })),
  );
}

const GOODWILL: OfficialDepreciationCategory = {
  key: 'il-2003-goodwill',
  legalReference: 'תקנות מס הכנסה (שיעור פחת למוניטין), התשס"ג-2003, תקנה 1',
  nameHe: 'מוניטין ששולם בעדם',
  name: 'Purchased goodwill',
  rate: 10,
  assetClass: 'GOODWILL',
  notes:
    'For goodwill bought from 1 July 2003. Goodwill bought from a relative or a foreign resident needs the assessing officer to be satisfied that the purchase was essential and made in good faith.',
};

export const OFFICIAL_DEPRECIATION_CATEGORIES: readonly OfficialDepreciationCategory[] = [
  ...scheduleRows(),
  GOODWILL,
];

/**
 * Rows that existed before the official list and are the same thing as one of its rows: such a row
 * becomes the official row in place, keeping its id (assets point at it), its name and its rate.
 * A row matches on its name, compared without case, together with its rate.
 */
export const EXISTING_ROWS_TO_ADOPT: readonly {
  key: string;
  /** The whole name of the existing row, in lower case */
  name: string;
}[] = [
  { key: 'il-1941-b-electronics-personal-computers', name: 'personal computers' },
  { key: 'il-1941-b-machinery-general', name: 'equipment' },
  { key: 'il-2003-goodwill', name: 'goodwill' },
];
