# Derma Redefined — Office Attendance, Leave & Payroll Salary-Cut System

## Key Features
1. **Multi-Language Support (English, Hindi, Hinglish)**
   - Language selector available right on the Login screen and Topbar (`English`, `हिन्दी (Hindi)`, `Hinglish`).
   - Default language: `English` for Admin Login / Super Admin; `Hinglish` for normal Login / Staff & operational users.
2. **2-Option Login + Case Rules + Security**
   - Strictly 2 login options: **Login** (auto-routes `Staff`, `Coordinator`, `Manager`, `Senior Manager`, `Owner`) and **Admin Login** (`Super Admin`).
   - User ID matching is **case-insensitive** (`.trim().toLowerCase()`); Password matching is **strictly case-sensitive**.
   - Passwords are stored as **salted SHA-256 hashes** (`js/crypto.js` & `Code.gs`). Super Admin credentials live in Apps Script `PropertiesService` (never stored in Google Sheets).
3. **Role Hierarchy & Visibility Controls + Locks**
   - Roles: `Super Admin`, `Owner`, `Senior Manager`, `Manager`, `Coordinator`, `Staff`.
   - Super Admin can create/edit/delete users (including setting/editing ID & password), lock/unlock visibility toggles, and manage root security.
   - Owner has operational, reporting, approval, and user-management access for subordinate roles, except Super-Admin-only root settings and Super-Admin-locked toggles.
4. **Two Separate Log Toggles**
   - **Attendance Status Log**: Shows only `Present`, `Leave / Off`, `EL`, or `SL`.
   - **Anti-Spoof & Geofence Audit Log**: Shows spoof flags, distance, polygon check, and rejected punch attempts.
5. **Marked Clinic Zone (Polygon + Tight Radius) & Auto-Reject -> Leave / Off**
   - Default Location: **डर्मा रीडिफाइंड बाय डॉ संपूर्ण** (`A64/ G II, Ramprastha Colony, Block A, Surya Nagar, Ghaziabad, Uttar Pradesh 201011`).
   - Uses Point-in-Polygon boundary + 60m tight radius fallback + anti-spoof checks.
   - Outside/spoofed punches are automatically **REJECTED** and auto-mark that day as **Leave / Off** until a valid inside-zone punch upgrades the day to **Present**.
6. **Leave Cycle & Salary Cut**
   - Exact month calendar days (`28/29/30/31`).
   - Earned Leave: `1.5/month` (Jan–Dec carry forward, expires after `31 Dec`, fresh cycle `1 Jan`).
   - Sick Leave: `4/year` (`Jan–Dec`).
   - Salary Cut: `max(0, Total Offs - (Approved EL + Approved SL))`.
   - Clean CSV & Print/PDF Monthly Salary-Cut Report export.

## Demo Credentials
- **Login Tab** (ID case-insensitive, Password exact case):
  - Staff: `EMP101` / `Staff@123` (also `EMP102`, `EMP103`)
  - Coordinator: `CRD201` / `Coord@123`
  - Manager: `MGR301` / `Mgr@123`
  - Senior Manager: `SMG401` / `Smgr@123`
  - Owner: `OWN501` / `Owner@123`
- **Admin Login Tab**:
  - Super Admin: `Jatinkhatri119@gmail.com` / `Komal@1201`

## Verification & Local Server
```bash
cd ~/antigem-workspace/web-apps/office-attendance-system
node tests/verify.mjs
python3 -m http.server 8080 --bind 127.0.0.1
```
Open `http://127.0.0.1:8080/`.
