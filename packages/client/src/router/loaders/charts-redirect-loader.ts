import { redirect, type LoaderFunctionArgs } from 'react-router';

/** Sends a link to one of the removed chart screens to the balance report, on the same dates. */
export async function chartsRedirectLoader({ request }: LoaderFunctionArgs): Promise<Response> {
  const { legacyChartsHref } =
    await import('../../components/screens/reports/balance-report/utils.js');
  return redirect(legacyChartsHref(new URL(request.url).searchParams));
}
