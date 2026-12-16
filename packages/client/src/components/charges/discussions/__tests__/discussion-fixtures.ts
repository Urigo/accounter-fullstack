import {
  DiscussionContentState,
  DiscussionKind,
  DocumentType,
  type DiscussionViewFieldsFragment,
} from '../../../../gql/graphql.js';

/** Generic people, items and texts for the discussions tests and stories. */

type Person = DiscussionViewFieldsFragment['startedBy'];
type Message = DiscussionViewFieldsFragment['messages'][number];

export const MEMBER_ONE: Person = {
  userId: '0193a1b2-0000-7000-8000-000000000001',
  name: 'Member One',
  isFormerMember: false,
};

export const MEMBER_TWO: Person = {
  userId: '0193a1b2-0000-7000-8000-000000000002',
  name: 'Member Two',
  isFormerMember: false,
};

export const FORMER_MEMBER: Person = {
  userId: '0193a1b2-0000-7000-8000-000000000003',
  name: 'Former Member',
  isFormerMember: true,
};

export const BUSINESS_ID = '0193a1b2-0000-7000-8000-0000000000b1';

export const CHARGE_ID = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

export function discussionMessage(id: string, extra: Partial<Message> = {}): Message {
  return {
    id,
    content: 'Is this the right invoice for this payment?',
    contentState: DiscussionContentState.Shown,
    createdAt: '2026-03-02T09:00:00.000Z' as unknown as Date,
    editedAt: null,
    removedAt: null,
    isMine: false,
    byAssistant: false,
    author: MEMBER_ONE,
    ...extra,
  };
}

export function discussion(
  id: string,
  extra: Partial<DiscussionViewFieldsFragment> = {},
): DiscussionViewFieldsFragment {
  return {
    id,
    kind: DiscussionKind.Issue,
    isOpen: true,
    canChangeKind: false,
    createdAt: '2026-03-02T09:00:00.000Z' as unknown as Date,
    removedItemLabel: null,
    onCharge: { id: CHARGE_ID },
    onDocument: null,
    onTransaction: null,
    startedBy: MEMBER_ONE,
    resolvedAt: null,
    resolvedBy: null,
    messages: [discussionMessage(`${id}-m1`)],
    ...extra,
  };
}

export const ON_INVOICE: Partial<DiscussionViewFieldsFragment> = {
  onCharge: null,
  onDocument: {
    id: 'document-1',
    documentType: DocumentType.Invoice,
    serialNumber: '1042',
    date: '2026-03-01',
  },
};

export const ON_TRANSACTION: Partial<DiscussionViewFieldsFragment> = {
  onCharge: null,
  onTransaction: {
    id: 'transaction-1',
    eventDate: '2026-03-03',
    sourceDescription: 'Bank transfer',
    amount: { formatted: '-1,000.00 ₪' },
  },
};
