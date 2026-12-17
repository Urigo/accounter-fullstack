import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IntegrationsSection_business$key } from '../../../../relay/__generated__/IntegrationsSection_business.graphql.js';
import { fragmentKey } from '../../../../relay/testing.js';
import { IntegrationsSection } from '../integrations-section.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { updateClientMock } = vi.hoisted(() => ({
  updateClientMock: vi.fn<(variables: unknown) => Promise<unknown>>(),
}));

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));

vi.mock('../../../../relay/section-query.js', () => ({
  useSectionQuery: () => [{ data: undefined, fetching: false, error: undefined }, vi.fn()],
}));

vi.mock('react-router-dom', () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));

vi.mock('@/hooks/use-update-client.js', () => ({
  useUpdateClient: () => ({ fetching: false, updateClient: updateClientMock }),
}));

// The fragment data, handed back as it is by the mocked `useFragment`
const business = {
  id: 'business-1',
  clientInfo: {
    id: 'business-1',
    integrations: {
      greenInvoiceInfo: null,
      hiveId: null,
      linearId: null,
      slackChannelKey: null,
      notionId: null,
      workflowyUrl: null,
    },
  },
};

describe('IntegrationsSection', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    updateClientMock.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const saveFirstIntegration = async (refetchBusiness: () => Promise<void>): Promise<void> => {
    await act(async () =>
      root.render(
        <IntegrationsSection
          business={fragmentKey<IntegrationsSection_business$key>(business)}
          refetchBusiness={refetchBusiness}
        />,
      ),
    );
    // The first configure button belongs to Green Invoice
    await act(async () => container.querySelector<HTMLButtonElement>('button')!.click());

    const input = document.body.querySelector<HTMLInputElement>('input#id')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        input,
        'new-id',
      );
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const save = [...document.body.querySelectorAll('button')].find(
      button => button.textContent === 'Save Changes',
    )!;
    await act(async () => save.click());
  };

  it('refetches the business once the integration is saved', async () => {
    updateClientMock.mockResolvedValue({ id: 'business-1' });
    const refetchBusiness = vi.fn().mockResolvedValue(undefined);

    await saveFirstIntegration(refetchBusiness);

    expect(updateClientMock).toHaveBeenCalledWith({
      businessId: 'business-1',
      fields: { integrations: { greenInvoiceId: 'new-id' } },
    });
    expect(refetchBusiness).toHaveBeenCalledTimes(1);
  });

  it('does not refetch when the save fails', async () => {
    updateClientMock.mockResolvedValue(undefined);
    const refetchBusiness = vi.fn().mockResolvedValue(undefined);

    await saveFirstIntegration(refetchBusiness);

    expect(updateClientMock).toHaveBeenCalledTimes(1);
    expect(refetchBusiness).not.toHaveBeenCalled();
  });
});
