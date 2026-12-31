---
'@accounter/opcn1214-generator': minor
---

Tax year 2025 now uses SHAAM's own 2025 specification of the 1214 OPCN file (dated 01/03/2026)
instead of a provisional copy of the 2024 layout.

- `declarations.fewMembersCompany62A` (1000@1032) is a required yes/no in a 2025 report (`true` → 1,
  `false` → 2; absent is `field.required`). In 2024 it stays an optional mark.
- New `declarations.undistributedProfitsSection6Applies` (1000@1103, yes/no), for 2025 only: a 2024
  report that sets it gets `input.shape`.
- New record 1000 codes for 2025: `073`, `166`, `167`, `169`, `170`, `171`, `173`, `175` (amounts, 0
  allowed). In a 2024 report they are `input.unknownCode`.
- The warning `struct.taxYear.provisionalLayout` is removed: no year borrows another year's layout
  any more.
