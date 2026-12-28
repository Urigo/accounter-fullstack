import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';

@Injectable({
  scope: Scope.Singleton,
  global: true,
})
export class CoinMarketCapProvider {
  constructor() {}

  public async getExchangeRates(
    coinmarketcapId: number,
    range?: { fromTimeStamp?: number; toTimeStamp?: number },
  ) {
    const rangeFilterQuery = range ? `&range=${range.fromTimeStamp}~${range.toTimeStamp}` : '';
    const url = new URL(
      `https://api.coinmarketcap.com/data-api/v3/cryptocurrency/detail/chart?id=${coinmarketcapId}${rangeFilterQuery}`,
    );

    try {
      const res = await fetch(url).catch(err => {
        const message = `Failed fetching data for ID="${coinmarketcapId}"`;
        console.error(`${message}: ${err}`);
        throw new Error(message);
      });

      const rateData = await res.json();
      const ratesObject: Record<string, { c?: Array<number> } | undefined> = rateData?.data?.points;

      if (!ratesObject || Object.keys(ratesObject).length === 0) {
        console.error(
          `Unexpected data received from URL: ${url.toString()}\nData: ${JSON.stringify(rateData)}`,
        );
        throw new Error(`Unexpected response`);
      }

      return ratesObject;
    } catch (e) {
      throw new GraphQLError(`CoinMarketCap Error: ${(e as Error).message}`);
    }
  }
}
