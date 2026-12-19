# Backup Manifest — `office-attendance-system`

- **Snapshot Date:** 2026-12-19 (IST)
- **Active Repository Path:** `/data/user/0/ai.antigem/files/home/antigem-workspace/web-apps/office-attendance-system`
- **GitHub Remote (`origin`):** `https://github.com/bunnykhatri33/office-attendance-system.git`
- **Source Commit (`origin/main`):** `3a2aae0` (`Add aurora split-stage sliding Login / Admin Login page (v42)`)
- **Backup Branch:** `backup/full-v39-snapshot`
- **Annotated Tag:** `v39-full-backup-20261219`
- **Local Archive:** `/data/user/0/ai.antigem/files/home/backups/office-attendance-system-v39-20261219.tar.gz`
- **Working Tree Status (pre-manifest):** Clean on `main` (fast-forwarded from `a9a4dba` to `3a2aae0`)
- **Test Verification:** `node tests/verify.mjs` — `ALL UPDATED VERIFICATION TESTS PASSED (100%).`

---

## Apps Script & `clasp` Snapshot Verification

- **Tracked Files Verified:** `Code.gs`, `appsscript.json`, `.clasp.json`, `.claspignore`, `push-all.sh`
- **`.clasp.json` Script ID:** `1G06a4OGvlMtHlfXH6Ruo1r2PysrGs1gl-ODSh5tv_Tb391DleZmW3mxZ` (`rootDir: "."`)
- **`appsscript.json`:**
  - `timeZone`: `Asia/Kolkata`
  - `runtimeVersion`: `V8`
  - `exceptionLogging`: `STACKDRIVER`
  - `webapp`: `executeAs: "USER_DEPLOYING"`, `access: "ANYONE_ANONYMOUS"`
- **Service Worker Cache Version (`sw.js`):** `derma-attendance-pwa-v42`
- **Live `clasp pull` Status:** Not executed in this environment because `@google/clasp` is not installed (`clasp` binary absent) and `~/.clasprc.json` OAuth credentials are not present. Local `Code.gs` and `appsscript.json` match `origin/main` (`3a2aae0`).

---

## Active Features Inventory

### 1. Attendance Rules & Leave Engine (`js/config.js`, `js/leave-engine.js`, `Code.gs`)
- **15-Minute / 3-Grace Rule:** `DEFAULT_SHIFT.gracePeriodMinutes = 15`, `MAX_MONTHLY_GRACE_CHANCES = 3` (`buildMonthlyGraceMap_` in `Code.gs`).
- **Working Hours & Auto Half-Day (HD) / Auto Leave (L):**
  - P-only early/late working-hours calculation.
  - Auto Half-Day (`HD`) and Auto Leave (`L`) on missing check-in/out up to today; future dates remain blank.
  - Manual status override & Missed Check-In/Out / Timing Adjustment approval queue (`handleSubmitAttendanceRequest_`, `handleReviewAttendanceRequest_`, `handleOverrideAttendanceStatus_`).
- **Weekly Off (WO) & Occasion Leaves:**
  - Individual per-employee `weekOffDay` support (`isScheduledWeekOffDate_`, `handleMarkWeekOff_`).
  - Fixed National Holidays (`NH`: Jan 1, Jan 26, Aug 15, Oct 2, Dec 25) + Birthday Leave (`BL`, 1 day) & Anniversary Leave (`AL`, 1 day).
  - Leave policy: `EL_PER_MONTH = 1.5`, `SL_PER_YEAR = 4`, `MAX_REGULAR_EL_PER_REQUEST = 6`, plus LOP/LWP salary-cut support.
- **Geofence & Anti-Spoof:** Clinic polygon + 60m radius (`28.6585, 77.3235`), accuracy/speed/timestamp age checks.

### 2. Jatin Shift & December 2026 Import (`js/dec2026-import.js`, `js/config.js`)
- **Jatin Khatri (`Jatin@dermaredefined`):** `shiftStart: "11:00"`, `shiftEnd: "20:00"`, `forceShift: true`, `weekOffDay: "Wednesday"`, `department: "Front Desk"`, `joinDate: "2026-12-01"`.
- **Super Admin Account (`Jatinkhatri119@gmail.com`):** Configured in `js/config.js` & `Code.gs`.
- **Biometric Import:** 15-employee Dec 2026 biometric dataset (`js/dec2026-import.js`) with Dec 1–11 corrections and pre-joining `Nil` handling.

### 3. 13-Role / Designation Multi-Select (`js/leave-engine.js`, `js/app.js`)
- `LETTER_DESIGNATION_PRESETS` (13 options):
  1. `Owner`
  2. `Senior Manager`
  3. `Manager`
  4. `Clinic Staff Coordinator`
  5. `Front Desk Manager`
  6. `Front Desk`
  7. `Senior Therapist`
  8. `Skin Therapist`
  9. `Laser Technician`
  10. `Nurse`
  11. `Pharmacist`
  12. `Social Media Executive`
  13. `Housekeeping`
- Role-specific Offer & Experience Letter paragraphs (`ROLE_LETTER_PARAGRAPHS`, including `SENIOR_MANAGER` and `SOCIAL_MEDIA`), plus Coordinator+ upward approvals and Manager+ salary visibility/editing controls.

### 4. English / Hinglish Defaults (`js/i18n.js`, `js/app.js`)
- English (`en`) set as default language (`v37+`), with full bilingual English / Hinglish (`hinglish`) toggle on both Login and App header (`login-lang-select`, `app-lang-select`).

### 5. Cycle Month Sync (`js/app.js`)
- Top `active-month-input` (`parseActiveYearMonth`) synchronized across Monthly Report, Attendance Status Log matrix, and Leave & Regularization History.

### 6. Offer Letter (1/1 A4) & Balanced Experience Letter (`js/app.js`, `js/leave-engine.js`, `index.html`)
- **Offer Letter:** Coordinator+ access, reusable full-page 1/1 A4 print/PDF layout (`#offer-letter-modal`), editable salary/designation/DOJ.
- **Experience Letter:** Balanced A4 layout (`#experience-letter-modal`) with role-wise duties and conduct notes.

### 7. Salary Slip (`js/app.js`, `Code.gs`)
- Single-page corporate payslip issued by **Samkull Healthcare Pvt. Ltd. (Unit: Derma Redefined By Dr. Sampurna)** with compact spacing, net payable breakdown, and no-signature note.

### 8. Checklist DEMO Tab & Role Visibility (`js/app.js`, `js/leave-engine.js`)
- Dedicated `Checklist` navigation tab (`#room-checklist-demo`, `DEMO` badge).
- **Role Visibility (`getChecklistAccessMode`):**
  - `submit` mode: Restricted to `Therapist` (`Skin Therapist`, `Senior Therapist`), `Nurse`, and `Housekeeping` staff.
  - `review` mode: Manager+ (`Manager`, `Senior Manager`, `Owner`, `Super Admin`) read-only oversight view with `ALL / THERAPIST / NURSE / HOUSEKEEPING` filter tabs and counts.
  - `none`: Hidden for other roles.

### 9. UI Adaptations (`index.html`, `css/styles.css`, `js/app.js`)
- **Aurora Split-Stage Login (`v42`):** Sliding Login / Admin Login page.
- **Onboarding & Security UI (`v39–v40`):** Upload dropzone queue (`uploadQueues` for leave & checklist), password strength meter, onboarding profile card, and self-service Change Password modal (`handleChangePassword_`).
- **PWA & Excel-style Matrix:** Auto-updating Service Worker (`sw.js`), date-wise 1..N Attendance Status Log matrix with Sunday/WO highlights and horizontal scroll.
