---
'@accounter/server': minor
'@accounter/client': minor
---

Tax incentive regimes gain what annual form 973 needs. `development_area` accepts `DISTRIBUTED` (a
distributed enterprise, מפעל מבוזר) with its `area_a_share`, and a regime records its approval
(`approval_status`, `approval_authority`, `approval_date`: form 973 Part A field 3). A migration adds
the columns and their constraints (the share is set exactly for a distributed enterprise; the
authority and date only for a received approval). `taxIncentivesForYear` derives `requiresForm973`,
`technologyEnterprise`, `firstBenefitYear` (the Part E baseline), `areaAShare` and `approval`, and its
statutory rates list both the area A and the other-area rate of a distributed enterprise. Form 901א
carries `DISTRIBUTED` in its header, and its printed sheet ticks both development area boxes for it.
The admin "Tax incentives" section edits the new fields (the share is shown for a distributed
enterprise, the authority and date for a received approval). Nothing computes form 973 yet.
A regime whose approval status is not recorded (every existing row, until someone fills it in) is an
open question, not a "no": when the best recorded status is `REQUESTED` or `NONE` and another active
form 973 regime is not recorded, the derived approval has a `null` status. `RECEIVED` still wins.
