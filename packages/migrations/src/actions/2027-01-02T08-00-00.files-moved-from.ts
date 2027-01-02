import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * The server can move the files that are at Cloudinary into the storage of its own
 * (`MOVE_FILES_FROM_CLOUDINARY`). `moved_from` remembers where each of them was. So they can be led
 * back for as long as Cloudinary has them, and Cloudinary's list can be compared with ours.
 *
 * To lead them back by hand, take the setting away and run this. The first line is for a role that is
 * subject to the row rules, as in production: it would find no files. What a business has twice on
 * the list goes back once, and is in our storage the second time.
 * `ALTER TABLE accounter_schema.files NO FORCE ROW LEVEL SECURITY;`
 * `UPDATE accounter_schema.files file
 *   SET storage = 'CLOUDINARY', storage_key = moved_from, moved_from = NULL
 *   WHERE moved_from IS NOT NULL
 *     AND NOT EXISTS (
 *       SELECT 1 FROM accounter_schema.files there
 *       WHERE there.owner_id = file.owner_id
 *         AND there.storage = 'CLOUDINARY' AND there.storage_key = file.moved_from
 *     )
 *     AND NOT EXISTS (
 *       SELECT 1 FROM accounter_schema.files twin
 *       WHERE twin.owner_id = file.owner_id
 *         AND twin.moved_from = file.moved_from AND twin.id < file.id
 *     );`
 * `ALTER TABLE accounter_schema.files FORCE ROW LEVEL SECURITY;`
 *
 * The migrator runs forward only. To roll back by hand, do the same, and then:
 * `ALTER TABLE accounter_schema.files DROP COLUMN moved_from;`
 */
export default {
  name: '2027-01-02T08-00-00.files-moved-from.sql',
  run: ({ sql }) => sql`
    ALTER TABLE accounter_schema.files
      ADD COLUMN moved_from TEXT,
      ADD CONSTRAINT files_moved_from_check CHECK (moved_from IS NULL OR storage = 'OWN');

    COMMENT ON COLUMN accounter_schema.files.moved_from IS
      'The address at Cloudinary that the file was moved from. Never for people to see, like storage_key';
    COMMENT ON COLUMN accounter_schema.files.sha256 IS
      'The hash of the file: as it was uploaded, or as Cloudinary kept it when it was moved from there. NULL where the server has not read the file itself';
  `,
} satisfies MigrationExecutor;
