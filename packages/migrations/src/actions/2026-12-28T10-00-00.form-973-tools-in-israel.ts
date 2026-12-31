import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Form 973 Part D: R&D tools used in Israel.
 *
 * `report_973_profiles.part_d_inputs` (jsonb) gains a member, `toolsInIsraelTaxCategoryIds`: the
 * ids of the tax categories of R&D tools (software, cloud services) that were used in Israel. The
 * R&D lines on them are the enterprise's own R&D in Israel (row 20) whatever the vendor's
 * country, because the place of a tool is where it is used. It is inherited like the other
 * members: a year that leaves it out uses the latest earlier year that has it, and a stored `[]`
 * means none from that year on.
 *
 * The column is jsonb and its check only asks for an object, so there is no change of structure:
 * this only updates the column comment.
 *
 * The migrator runs forward only. To roll back by hand, restore the comment of
 * `2026-12-18T15-00-00.form-973-part-d-classification`.
 */
export default {
  name: '2026-12-28T10-00-00.form-973-tools-in-israel.sql',
  run: ({ sql }) => sql`
comment on column accounter_schema.report_973_profiles.part_d_inputs is
    '{ unrelatedAbroadQualifying, knowledgeAcquisitions: [{ description, amount, year, location, qualifying }], toolsInIsraelTaxCategoryIds: [uuid] }: Part D settings, the capitalised knowledge acquisitions of row 21 (location is ISRAEL or ABROAD), and the tax categories of R&D tools used in Israel (their lines are direct R&D in Israel, row 20, whatever the country of the vendor). Each member is inherited from the latest earlier year that has it; an empty list means none from this year on.';
`,
} satisfies MigrationExecutor;
