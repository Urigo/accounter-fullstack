---
'@accounter/server': patch
---

Start fixing #4868 on the charges surface: the tag providers now invalidate their per-request
DataLoader caches **after** the database write resolves instead of before it.

- `TagsProvider` (`addNewTag`, `renameTag`, `deleteTag`, `updateTagParent`): `clearCache()` runs
  after the query returns, so a tag read during the write can no longer leave the pre-write row
  cached in the mutation payload.
- `ChargeTagsProvider` (`clearChargeTags`, `clearAllChargeTags`, `insertChargeTag`,
  `updateChargeTagPart`): `invalidateTagsByChargeID()` runs after the write resolves, so a
  `getTagsByChargeIDLoader` read made during an in-flight write (e.g. while `insertChargeTag`
  awaits the admin context) is cleared rather than served from cache afterwards.
