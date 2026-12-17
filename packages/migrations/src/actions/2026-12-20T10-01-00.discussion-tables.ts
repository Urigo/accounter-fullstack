import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Discussions on charges, documents and transactions (`docs/charge-discussions/design.md` §3).
 *
 * `discussions`: one row per discussion, attached to exactly one item.
 * - `charge_id`, `document_id`, `transaction_id`: exactly one is set (`discussions_one_item`). Each
 *   is a composite foreign key `(owner_id, <item>_id)` onto the item's `(owner_id, id)` unique
 *   index (`2026-12-20T10-00-00.index-owner-id-on-discussed-items.ts`), so the database refuses a
 *   discussion on another business's item. ON DELETE RESTRICT: an item that has discussions cannot
 *   be deleted; the server moves or deletes them first, on purpose.
 * - `kind` is 'note' or 'issue'. Only an issue is ever resolved (`discussions_note_unresolved`),
 *   and the resolver (`resolved_by`, `resolved_by_name`) is set exactly while it is resolved
 *   (`discussions_resolution_consistent`): reopening clears all three.
 * - User ids (`started_by`, `resolved_by`) have no foreign key: they outlive the membership. The
 *   resolver's name is copied at write time for the same reason.
 * - `removed_item_label` names a deleted document whose discussions moved up to its charge.
 * - The `(owner_id, id)` unique constraint backs the messages' composite foreign key.
 *
 * `discussion_messages`: the first message and every reply.
 * - `(owner_id, discussion_id)` references the discussion, so a message stays in its discussion's
 *   business; deleting a discussion deletes its messages.
 * - `author_name` is the author's name when they wrote it ("Unknown member" when none is known).
 * - `agent_client` is the `X-Agent-Client` value when an assistant wrote it for the author.
 * - `discussion_messages_content_state`: a live message has 1 to 10,000 characters of content
 *   that is not only whitespace (the server stores it trimmed); a removed one (`removed_at` set)
 *   has `content` null and no `mentions`. Removing a message erases its text from the database.
 * - `created_at` defaults to `clock_timestamp()`, so messages written in one transaction still
 *   order by when they were written.
 *
 * Indexes (design §9): per item column, one on every discussion and one on open issues only, for
 * the counts and the "has open issues" filter; on messages, the thread order, the `mentions` GIN
 * and a `pg_trgm` GIN on `content` for search (pg_trgm is installed by
 * `2026-03-23T12-00-00.index-search-strings.ts`).
 *
 * The foreign keys are declared in CREATE TABLE, so there are no existing rows to validate (a
 * validation query against the forced-RLS item tables would need a business context).
 *
 * RLS for both tables is in `2026-12-20T10-02-00.rls-discussion-tables.ts`.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE IF EXISTS accounter_schema.discussion_messages, accounter_schema.discussions;`
 */
export default {
  name: '2026-12-20T10-01-00.discussion-tables.sql',
  run: ({ sql }) => sql`
CREATE TABLE IF NOT EXISTS accounter_schema.discussions
(
    id                 uuid        DEFAULT uuidv7() NOT NULL
        CONSTRAINT discussions_pk PRIMARY KEY,
    owner_id           uuid                         NOT NULL,
    charge_id          uuid,
    document_id        uuid,
    transaction_id     uuid,
    kind               text                         NOT NULL
        CONSTRAINT discussions_kind_check CHECK (kind IN ('note', 'issue')),
    resolved_at        timestamptz,
    resolved_by        uuid,
    resolved_by_name   text,
    started_by         uuid                         NOT NULL,
    removed_item_label text,
    created_at         timestamptz DEFAULT now()    NOT NULL,
    updated_at         timestamptz DEFAULT now()    NOT NULL,
    CONSTRAINT discussions_one_item
        CHECK (num_nonnulls(charge_id, document_id, transaction_id) = 1),
    CONSTRAINT discussions_note_unresolved
        CHECK (kind = 'issue' OR resolved_at IS NULL),
    CONSTRAINT discussions_resolution_consistent
        CHECK ((resolved_at IS NULL) = (resolved_by IS NULL)
           AND (resolved_at IS NULL) = (resolved_by_name IS NULL)),
    CONSTRAINT discussions_owner_id_id_unique UNIQUE (owner_id, id),
    CONSTRAINT discussions_charge_fk
        FOREIGN KEY (owner_id, charge_id)
            REFERENCES accounter_schema.charges (owner_id, id)
            ON DELETE RESTRICT,
    CONSTRAINT discussions_document_fk
        FOREIGN KEY (owner_id, document_id)
            REFERENCES accounter_schema.documents (owner_id, id)
            ON DELETE RESTRICT,
    CONSTRAINT discussions_transaction_fk
        FOREIGN KEY (owner_id, transaction_id)
            REFERENCES accounter_schema.transactions (owner_id, id)
            ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS discussions_charge_id_index
    ON accounter_schema.discussions (charge_id)
    WHERE charge_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS discussions_document_id_index
    ON accounter_schema.discussions (document_id)
    WHERE document_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS discussions_transaction_id_index
    ON accounter_schema.discussions (transaction_id)
    WHERE transaction_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS discussions_open_issues_charge_id_index
    ON accounter_schema.discussions (charge_id)
    WHERE charge_id IS NOT NULL AND kind = 'issue' AND resolved_at IS NULL;
CREATE INDEX IF NOT EXISTS discussions_open_issues_document_id_index
    ON accounter_schema.discussions (document_id)
    WHERE document_id IS NOT NULL AND kind = 'issue' AND resolved_at IS NULL;
CREATE INDEX IF NOT EXISTS discussions_open_issues_transaction_id_index
    ON accounter_schema.discussions (transaction_id)
    WHERE transaction_id IS NOT NULL AND kind = 'issue' AND resolved_at IS NULL;

DROP TRIGGER IF EXISTS set_updated_at ON accounter_schema.discussions;
CREATE TRIGGER set_updated_at
    BEFORE UPDATE ON accounter_schema.discussions
    FOR EACH ROW
    EXECUTE FUNCTION accounter_schema.update_general_updated_at();

CREATE TABLE IF NOT EXISTS accounter_schema.discussion_messages
(
    id            uuid        DEFAULT uuidv7()          NOT NULL
        CONSTRAINT discussion_messages_pk PRIMARY KEY,
    owner_id      uuid                                  NOT NULL,
    discussion_id uuid                                  NOT NULL,
    author_id     uuid                                  NOT NULL,
    author_name   text                                  NOT NULL,
    agent_client  text,
    content       text,
    mentions      uuid[]      DEFAULT '{}'              NOT NULL,
    created_at    timestamptz DEFAULT clock_timestamp() NOT NULL,
    edited_at     timestamptz,
    removed_at    timestamptz,
    CONSTRAINT discussion_messages_content_state CHECK (
        (removed_at IS NULL
            AND content IS NOT NULL
            AND char_length(content) BETWEEN 1 AND 10000
            AND content ~ '[^[:space:]]')
        OR (removed_at IS NOT NULL
            AND content IS NULL
            AND cardinality(mentions) = 0)
    ),
    CONSTRAINT discussion_messages_discussion_fk
        FOREIGN KEY (owner_id, discussion_id)
            REFERENCES accounter_schema.discussions (owner_id, id)
            ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS discussion_messages_discussion_index
    ON accounter_schema.discussion_messages (discussion_id, created_at, id);
CREATE INDEX IF NOT EXISTS discussion_messages_mentions_index
    ON accounter_schema.discussion_messages USING gin (mentions);
CREATE INDEX IF NOT EXISTS discussion_messages_content_trgm_index
    ON accounter_schema.discussion_messages USING gin (content gin_trgm_ops);
`,
} satisfies MigrationExecutor;
