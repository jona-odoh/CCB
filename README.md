# CCB Asset Declaration — State Office Management System

Offline-first desktop application for **Code of Conduct Bureau (CCB) State Offices** in Nigeria.
Built with **Tauri 2 + Vue 3 + SQLite** — zero internet dependency at runtime.

---

## Key Features
- **Organizations (MDAs)**: Full CRUD, LGPO / SPO / FPO categorization, MDA codes, Excel template/import/export, per-organization compliance %.
- **Declarants**: Full CRUD, rank/grade level/department/LGA, live duplicate warning (Staff ID or Name+Organization), Excel import with preview & row-level error reporting, Excel export.
- **Declarations & Official FORM CCB 1 Slip**:
  - Automatic unique acknowledgement reference numbers: `CATEGORY/STATE_CODE/ORG_OR_LGA/YEAR2/6-digit` (e.g. `FPO/NAS/NYSC/26/000039`, `SPO/NAS/MOH/26/000001`, `LGPO/NAS/LAFIA/26/000001`).
  - Official A4 portrait FORM CCB 1 print layout with watermark, copies in words+figures, and optional Issuing Authority signature image.
- **Defaulters / Non-Submitters**: Filter by organization, category, LGA, and cycle year; days overdue & last declaration date; Excel export and A4 landscape print.
- **4-Year Verification & Visits**: Verification due queue, verification records, organization visit scheduling & outcome tracking.
- **Activities & Audit Logs**: Sensitization/training/visit/tribunal activity log and full user audit trail.
- **Reports**: Compliance, Declarations, Defaulters, Verification Due, Visits, Activities, Executive Summary with offline CSS bar charts, Excel export, and print.
- **Yearly License & Activation**: 30-day trial from first setup, Ed25519 signed 1-year keys, 14-day grace period, then read-only mode (data is never locked).
- **Backup & Restore**: Timestamped SQLite database backup (saved locally + browser download), restore with automatic pre-restore safety backup, 7-day backup reminder.
- **Role-Based Access Control**: `director`, `admin`, `registry`, `verification`, `viewer`.

---

## First-Time Installation & Setup

1. Run the Windows installer (`CCB Asset Declaration_1.0.0_x64-setup.exe`).
2. Launch **CCB Asset Declaration**.
3. Sign in with the default administrator credentials:
   - **Username**: `admin`
   - **Password**: `admin123`
4. **Forced Password Change**: On first login you will be required to set a new password before accessing the dashboard.
5. **Initial State Office Setup**: Select your State (auto-fills the 3-letter State Code, e.g. `Nasarawa` → `NAS`) and enter your Office Name.
6. Configure Issuing Authority details and optional signature in **Settings → Issuing Authority**.

---

## Deploying to Another State Office

Every state office receives the **same installer**. On first launch:
- A fresh local SQLite database is created automatically.
- During Initial Setup, the office selects its own State (e.g., `Kogi` → `KOG`, `Lagos` → `LAG`) and Office Name.
- All generated reference numbers automatically use that state's 3-letter code.

---

## Data Location

All data is stored locally on the machine in the Windows AppData folder:
- **Database**: `%APPDATA%\com.ccb.state-office\ccb.db`
- **Local Backups**: `%APPDATA%\com.ccb.state-office\backups\`

---

## Backup & Restore

- Go to **Settings → Backup** (Director / Admin).
- **Backup Now**: Flushes SQLite WAL, saves a timestamped copy in `%APPDATA%\com.ccb.state-office\backups\`, downloads a `.db` copy for external storage (USB/drive), and updates the last backup timestamp.
- **Restore from Backup** (Director only): Select a `.db` backup file and confirm. The app validates the SQLite header, automatically saves a safety backup (`safety_before_restore_*.db`) before overwriting `ccb.db`, and prompts to restart the app.
- If no backup has been taken in 7 days, a dismissible reminder banner appears on the Dashboard.

---

## Yearly License Activation & Renewal

- New installations start with a **30-day trial**.
- Expiry banners appear at 30 / 7 / 1 days remaining. After expiry, there is a **14-day grace period**, followed by **read-only mode** (viewing, searching, printing slips/reports, exporting, and backups remain available).
- To activate or renew (Director only):
  1. Open **Settings → License** (or click the license badge in the top bar).
  2. Copy the **Machine ID** and send it to CCB Headquarters / vendor.
  3. Paste the signed activation key or click **Import from File** (`.txt`/`.lic`).
- Vendor key generation instructions are in `tools/keygen/README.md`.

---

## Building the Windows NSIS Installer (Developer)

Prerequisites:
- Node.js 18+
- Rust toolchain (`rustup`, MSVC target)
- Visual Studio Build Tools (C++ desktop workload, `vcvars64.bat`)

### Regenerate App Icons (from `public/ccb-logo.png`)
```powershell
npx tauri icon public/ccb-logo.png
```

### Build Installer
Open **x64 Native Tools Command Prompt for VS** (or initialize `vcvars64.bat` first):
```bat
call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
cd C:\dev\ccb
npm run tauri build
```

### Installer Output Path
```
C:\dev\ccb\src-tauri\target\release\bundle\nsis\CCB Asset Declaration_1.0.0_x64-setup.exe
```
