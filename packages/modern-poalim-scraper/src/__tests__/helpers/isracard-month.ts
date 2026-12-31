type Fields = Record<string, unknown>;

/** The fields every record of the answer has, none of them in use. */
const COMMON = {
  EsbServicesCall: null,
  accountErrorCode: null,
  bcKey: null,
  displayProperties: null,
  isButton: 'false',
  isCaptcha: 'false',
  isError: 'false',
  message: null,
  requestNumber: null,
  returnCode: null,
  returnMessage: null,
  siteName: null,
  stage: null,
  tablePageNum: '0',
};

/** A made-up deal abroad, with every field the site sends. */
export const abroadTxn = (fields: Fields = {}) => ({
  ...COMMON,
  adendum: null,
  cardIndex: '0',
  city: 'SOMEWHERE',
  currencyId: 'USD',
  currentPaymentCurrency: 'USD',
  dealsInbound: null,
  dealSum: null,
  dealSumOutbound: '10.00',
  dealSumType: null,
  fullPaymentDate: '10/01/2024',
  fullPurchaseDate: null,
  fullPurchaseDateOutbound: '15/12/2023',
  fullSupplierNameHeb: null,
  fullSupplierNameOutbound: 'EXAMPLE SHOP',
  horaatKeva: null,
  isHoraatKeva: 'false',
  isShowDealsOutbound: '_',
  isShowLinkForSupplierDetails: null,
  kodMatbeaMekori: null,
  moreInfo: null,
  paymentDate: '10/01',
  paymentSum: null,
  paymentSumOutbound: '10.00',
  paymentSumSign: null,
  purchaseDate: null,
  purchaseDateOutbound: '15/12',
  solek: null,
  specificDate: null,
  supplierId: null,
  supplierName: null,
  supplierNameOutbound: 'EXAMPLE SHOP',
  voucherNumber: null,
  voucherNumberRatz: null,
  voucherNumberRatzOutbound: '000000001',
  ...fields,
});

/** A made-up deal in Israel, with every field the site sends. */
export const israelTxn = (fields: Fields = {}) => ({
  ...COMMON,
  adendum: null,
  cardIndex: '0',
  city: null,
  currencyId: 'ש"ח',
  currentPaymentCurrency: null,
  dealsInbound: 'yes',
  dealSum: '25.00',
  dealSumOutbound: null,
  dealSumType: '1',
  fullPaymentDate: null,
  fullPurchaseDate: '15/12/2023',
  fullPurchaseDateOutbound: null,
  fullSupplierNameHeb: 'חנות לדוגמה',
  fullSupplierNameOutbound: null,
  horaatKeva: null,
  isHoraatKeva: 'false',
  isShowDealsOutbound: null,
  isShowLinkForSupplierDetails: 'yes',
  kodMatbeaMekori: 'ש"ח',
  moreInfo: null,
  paymentDate: null,
  paymentSum: '25.00',
  paymentSumOutbound: null,
  paymentSumSign: null,
  purchaseDate: '15/12',
  purchaseDateOutbound: null,
  solek: 'I',
  specificDate: null,
  supplierId: '1234567',
  supplierName: 'חנות לדוגמה',
  supplierNameOutbound: null,
  voucherNumber: '1234567',
  voucherNumberRatz: '123456789',
  voucherNumberRatzOutbound: null,
  ...fields,
});

const HOLDER_ID = '123456789';

const totals = { ...COMMON, totalDollar: null, totalEuro: null, totalNis: '35.00' };

/** One card's part of a month: its deals, and changes to its totals. */
type Card = { abroad?: unknown[]; israel?: unknown[]; totals?: Fields };

/**
 * A made-up month of a login with these cards (1111, 2222, 3333), as the site answers it. `fields`
 * change the month's own.
 */
export function isracardMonth(cards: readonly Card[], fields: Fields = {}) {
  const parts = cards.map((card, index) => ({
    [`Index${index}`]: {
      '@AllCards': 'AllCards',
      CurrentCardTransactions: [
        {
          '@cardTransactions': String(index),
          txnAbroad: card.abroad ?? null,
          txnInfo: null,
          txnIsrael: card.israel ?? null,
        },
      ],
    },
    [`card${index}`]: [
      { ...totals, currentId: String(index), holderId: HOLDER_ID, holderName: null, ...card.totals },
    ],
  }));
  return {
    Header: { Status: '1', Message: null },
    CardsTransactionsListBean: {
      EsbServicesCall: null,
      accountErrorCode: null,
      bcKey: null,
      card6Digits: '123456',
      cardIdx: cards.map((_, index) => index).join(','),
      cardNumberList: cards.map((_, index) => String(index + 1).repeat(4)),
      cardNumberTail: '1111',
      currentDate: '01/01/2024',
      dateList: ['01/2024'],
      displayProperties: '',
      endDate: null,
      isButton: 'false',
      isCaptcha: 'false',
      isCashBack: 'false',
      isError: 'false',
      isShowDealsInboundForCharge: 'yes',
      isShowDealsInboundForInfo: 'NO',
      isThereData: '1',
      isTooManyRecords: null,
      message: null,
      moed: '202401',
      month: '01',
      payDay: '10',
      paymentPercent: null,
      paymentSum: '000',
      requestNumber: null,
      returnCode: null,
      returnMessage: null,
      selectedCardIndex: '0',
      selectedCardInfo: '',
      selectedDateIndex: '23',
      siteName: null,
      specificDate: null,
      stage: null,
      startDate: null,
      tablePageNum: '0',
      totalChargeDollar: null,
      totalChargeEuro: null,
      totalChargeNis: '35.00',
      totalDebit: null,
      userId: HOLDER_ID,
      year: '2024',
      [`id${HOLDER_ID}`]: [
        { ...totals, currentId: HOLDER_ID, holderId: null, holderName: 'Example Holder' },
      ],
      ...Object.assign({}, ...parts),
      ...fields,
    },
  };
}
