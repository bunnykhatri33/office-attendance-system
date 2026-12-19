# Google Sheets → Standalone Database Migration Schema (`MIGRATION_SCHEMA.md`)

- **Target Cutover Branch:** `feat/sheets-free-glass-ui`
- **Source Reference:** `Code.gs` (`ensureInitialized_`), `js/config.js`, `js/dec2026-import.js`, `js/leave-engine.js`
- **Export Script:** `scripts/export-sheet-data.mjs`
- **Import / Seed Script:** `scripts/import-sheet-data.ts`

---

## 1. Google Sheet Tabs & Column Mapping

### Tab 1: Staff Master (`Users`)
| Sheet Column | Target DB Field | Type | Notes |
| --- | --- | --- | --- |
| `id` | `id` | `string` (PK, lowercase) | Normalized email/login ID |
| `displayId` | `displayId` | `string` | Display login ID |
| `salt` | `salt` | `string` | Password salt |
| `passwordHash` | `passwordHash` | `string` | SHA-256 salted hash |
| `name` | `name` | `string` | Full name |
| `role` | `role` | `enum` | `Staff`, `Coordinator`, `Manager`, `Senior Manager`, `Owner`, `Super Admin` |
| `department` | `department` | `string` | Multi-select / 13 clinic roles & departments |
| `monthlySalary` | `monthlySalary` | `number` | Monthly gross INR (Manager+ visibility rules) |
| `joinDate` | `joinDate` | `YYYY-MM-DD` | Pre-joining dates render as `Nil` / blank |
| `shiftStart` | `shiftStart` | `HH:mm` | e.g., Jatin Khatri `11:00` |
| `shiftEnd` | `shiftEnd` | `HH:mm` | e.g., Jatin Khatri `20:00` |
| `weekOffDay` | `weekOffDay` | `string` | Weekday name (e.g., `Wednesday` for Jatin) |
| `empCode` | `empCode` | `string` | Auto-generated `EMP-001`.. |

### Tab 2: Attendance (`Attendance`)
| Sheet Column | Target DB Field | Type | Notes |
| --- | --- | --- | --- |
| `id` | `id` | `string` (PK) | Record ID |
| `empId` | `empId` | `string` (FK → `users.id`) | Lowercase employee ID |
| `date` | `date` | `YYYY-MM-DD` | `>= 2026-12-12` future dates kept blank |
| `checkIn` | `checkIn` | `HH:mm` \| `""` | Present check-in |
| `checkOut` | `checkOut` | `HH:mm` \| `""` | Present check-out |
| `status` | `status` | `string` | `P`, `HD`, `L`, `WO`, `NH`, `BL`, `AL`, `LOP`, `LWP`, `Nil` |
| `offUnits` | `offUnits` | `number` | `0`, `0.5`, `1` |
| `lat`, `lng`, `accuracy`, `distanceMeters`, `insidePolygon` | `geo` | `object` | Geofence telemetry |
| `antiSpoofStatus`, `antiSpoofNotes` | `antiSpoof` | `object` | Audit status & notes |
| `timestamp` | `timestamp` | `number` | Epoch ms |
| `manualOverrideStatus`, `overrideReason`, `overriddenBy`, `overriddenAt` | `override` | `object` | Manager+ manual override |
| `workedOnWeekOff`, `compOffEarned`, `shiftCode` | `shiftMeta` | `object` | Week-off work & comp-off tracking |

### Tab 3: Leaves / LWP (`Leaves`)
| Sheet Column | Target DB Field | Type | Notes |
| --- | --- | --- | --- |
| `id` | `id` | `string` (PK) | Leave request ID |
| `empId` | `empId` | `string` (FK → `users.id`) | Employee ID |
| `type` | `type` | `string` | `EL`, `SL`, `BL`, `AL`, `LOP`, `LWP`, `CL` |
| `days` | `days` | `number` | Leave duration |
| `startDate`, `endDate` | `startDate`, `endDate` | `YYYY-MM-DD` | Inclusive range |
| `year`, `month` | `year`, `month` | `number` | Cycle month indexing |
| `reason` | `reason` | `string` | Applicant reason |
| `status` | `status` | `string` | `Pending`, `Approved`, `Rejected` |
| `reviewedBy` | `reviewedBy` | `string` | Approver ID |
| `createdAt` | `createdAt` | `number` | Epoch ms |
| `requestKind` | `requestKind` | `string` | `LEAVE` / `LWP` |

### Tab 4: Regularization / Missed Check-In (`AttendanceRequests`)
| Sheet Column | Target DB Field | Type | Notes |
| --- | --- | --- | --- |
| `id` | `id` | `string` (PK) | Request ID |
| `empId` | `empId` | `string` (FK → `users.id`) | Employee ID |
| `reqType` | `reqType` | `string` | `MISSED_CHECKIN`, `MISSED_CHECKOUT`, `TIMING_ADJUSTMENT` |
| `date` | `date` | `YYYY-MM-DD` | Target date |
| `checkIn`, `checkOut` | `checkIn`, `checkOut` | `HH:mm` | Requested times |
| `desiredStatus` | `desiredStatus` | `string` | e.g., `P`, `HD` |
| `reason` | `reason` | `string` | Justification |
| `status` | `status` | `string` | `Pending`, `Approved`, `Rejected` |
| `reviewedBy` | `reviewedBy` | `string` | Reviewer ID |
| `createdAt` | `createdAt` | `number` | Epoch ms |

### Tab 5: Checklist Logs (`ChecklistLogs` / `roomChecklists`)
| Sheet Column | Target DB Field | Type | Notes |
| --- | --- | --- | --- |
| `id` | `id` | `string` (PK) | Checklist submission ID |
| `empId` | `empId` (FK → `users.id`) | `string` | Submitter ID |
| `empName` | `empName` | `string` | Submitter display name |
| `department`, `role` | `department`, `role` | `string` | Used for `THERAPIST` / `NURSE` / `HOUSEKEEPING` track |
| `track` | `track` | `enum` | `THERAPIST`, `NURSE`, `HOUSEKEEPING` |
| `date` | `date` | `YYYY-MM-DD` | Submission date |
| `roomName` | `roomName` | `string` | Room / station |
| `itemsJson` | `items` | `jsonb` | Checklist item statuses |
| `notes` | `notes` | `string` | Remarks |
| `attachmentName` | `attachmentName` | `string` | Uploaded proof filename |
| `submittedAt` | `submittedAt` | `number` | Epoch ms |
| `status` | `status` | `string` | `SUBMITTED`, `REVIEWED` |

---

## 2. Mandatory Cutover Normalization Rules

1. **4-Staff Exclusion (`REMOVE`):** Exclude `komal@dermaredefined`, `harmeet@dermaredefined`, `radhika@dermaredefined`, `zeba@dermaredefined` from active staff & attendance.
2. **Jatin Khatri Shift:** Force `shiftStart = "11:00"` (`11:00 AM`), `shiftEnd = "20:00"` (`8:00 PM`), `weekOffDay = "Wednesday"`.
3. **Working Hours (`P`-only):** Compute early/late/working hours only when `status === 'P'` and both `checkIn` and `checkOut` exist.
4. **Pre-Joining (`Nil`) & Future (`12-12-2026+`) Blank:** Dates before `joinDate` normalize to `Nil` (blank); dates `>= 2026-12-12` in the Dec 2026 import window stay blank unless explicitly punched.
5. **Language Defaults:** Default UI language is `en` (`English`); `Housekeeping` staff default to `hinglish` (`Hinglish`).
6. **Checklist Access:** Only `Therapist`, `Nurse`, and `Housekeeping` submit checklists; `Manager+` (`Manager`, `Senior Manager`, `Owner`, `Super Admin`) view the separate read-only review queue.
