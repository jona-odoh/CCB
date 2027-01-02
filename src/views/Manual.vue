<script setup>
import { ref, computed, onMounted } from 'vue';
import { useSettingsStore } from '@/stores/settings';
import { useAuthStore } from '@/stores/auth';
import { printHtml } from '@/services/print';
import {
  BookOpen,
  Search,
  Printer,
  Rocket,
  Building2,
  LayoutDashboard,
  Users,
  FileText,
  AlertTriangle,
  CalendarClock,
  ShieldCheck,
  Activity,
  ClipboardList,
  BarChart2,
  FileSpreadsheet,
  UsersRound,
  Key,
  Database,
  Wrench,
  Info,
} from 'lucide-vue-next';

const settingsStore = useSettingsStore();
const authStore = useAuthStore();
const searchQuery = ref('');

const sections = [
  {
    id: 'getting-started',
    title: '1. Getting Started',
    icon: Rocket,
    route: '/login',
    summary: 'Signing in, first-login password change, and navigating the workspace.',
    steps: [
      'Launch CCB Asset Declaration from the Windows Start Menu or Desktop shortcut.',
      'Sign in with the credentials issued by your State Office Director or Administrator.',
      'On first login, you will be redirected to Change Password before accessing the Dashboard.',
      'Use the left sidebar to switch between modules and the topbar search to jump directly to any declarant, organization, or reference number.',
    ],
    tip: 'The application works 100% offline. All data is stored locally in an encrypted-capable SQLite database on this PC.',
  },
  {
    id: 'setup-state-office',
    title: '2. Setup State Office',
    icon: Building2,
    route: '/setup',
    summary: 'Initial state office configuration and slip header settings.',
    steps: [
      'On first run after installing, select your State (e.g., Nasarawa — NAS) and confirm the Office Name.',
      'The 3-letter State Code is saved automatically and used in all acknowledgement reference numbers (e.g., FPO/NAS/NYSC/26/000001).',
      'To customize slip address lines, telephone, email, or the Issuing Authority name & signature, open Settings → Office Settings and Settings → Issuing Authority.',
    ],
    tip: 'Changing the State Code after activating a license is restricted to the Director and invalidates the active license.',
  },
  {
    id: 'dashboard',
    title: '3. Dashboard',
    icon: LayoutDashboard,
    route: '/',
    summary: 'Real-time compliance overview, KPI cards, and submission trends.',
    steps: [
      'KPI cards show Total MDAs, Total Declarants, Declarations Submitted (current year), Defaulters, Declaration Due (4-Year), and Upcoming Visits.',
      'Click any KPI card to open the corresponding filtered register.',
      'Review Compliance by MDA (Bottom 10), Recent Declarations, and the Monthly Submission Trend chart.',
      'Watch for top banners indicating license expiry reminders or the 7-day backup reminder.',
    ],
  },
  {
    id: 'organizations',
    title: '4. Organizations (MDAs)',
    icon: Building2,
    route: '/organizations',
    summary: 'Registering Federal, State, and Local Government organizations.',
    steps: [
      'Open Organizations (MDAs) and click Add Organization.',
      'Select the Category: FPO (Federal), SPO (State), or LGPO (Local Government).',
      'Enter a unique 2–10 character uppercase Code (e.g., NYSC, MOH, LAFIA). For LGPO, use the LGA name.',
      'Click any organization row to open its detail page showing declarants, submitted count, non-submitters, and compliance percentage.',
    ],
    tip: 'Editing an organization code does not alter reference numbers already issued for past declarations.',
  },
  {
    id: 'declarants',
    title: '5. Declarants',
    icon: Users,
    route: '/declarants',
    summary: 'Managing public officers, custom columns, and register printing.',
    steps: [
      'Open Declarants and click Add Declarant to register an officer under an organization.',
      'The first column displays Reference No. (from the officer’s latest active declaration) or "—" if none has been submitted yet.',
      'Use the Columns button above the table to show/hide optional columns (Staff ID, Department, Category, LGA, Phone, Email, Next Due, Verification Status). Your layout is saved per user.',
      'Click Print to print visible columns or Export All to export all columns to Excel.',
    ],
  },
  {
    id: 'receive-declaration',
    title: '6. Receive Declaration & Slip Printing',
    icon: FileText,
    route: '/declarations',
    summary: 'Recording declarations, court sworn dates, and printing official FORM CCB 1 slips.',
    steps: [
      'Open a declarant’s profile (Declarants → View) or Declaration Due and click Receive Declaration.',
      'Select Declaration Type (Entry, Periodic, or Exit), enter Date Submitted, Date Sworn to Court, and Copies (1–10).',
      'Submit to atomically generate a unique Reference No. (CATEGORY/STATE/CODE/YY/6-digit) and calculate the +4 year Next Due Date.',
      'In the FORM CCB 1 Slip Preview, toggle Include Saved Signature and Copies on Page (2 per A4 default or 1), then click Print. In the print dialog, set Margins: None and turn off Headers and footers.',
      'To void an erroneous declaration, Director/Admin can click Void and record a reason; the reference number remains permanently burned.',
    ],
  },
  {
    id: 'defaulters',
    title: '7. Defaulters',
    icon: AlertTriangle,
    route: '/defaulters',
    summary: 'Tracking officers who failed to submit their declaration on time.',
    steps: [
      'Open Defaulters to view public officers whose declaration due date has passed without a valid submission.',
      'Filter by Organization, Category (LGPO/SPO/FPO), LGA, or Due Year.',
      'Export the list to Excel (grouped by MDA + Summary sheet) or click Print List for A4 landscape printing.',
    ],
    tip: 'Defaulters = failed to submit. Declaration Due = 4-year redeclaration cycle approaching or overdue.',
  },
  {
    id: 'declaration-due',
    title: '8. Declaration Due (4-Year)',
    icon: CalendarClock,
    route: '/declaration-due',
    summary: 'Declarants due to submit a fresh declaration under the 4-year cycle.',
    steps: [
      'Open Declaration Due to track officers whose next declaration due date is overdue or approaching within 30 or 90 days.',
      'Filter by window (Overdue + Next 90 Days, Overdue Only, Upcoming 30d/90d), Organization, Category, LGA, or Year.',
      'Click the Receive Declaration icon to record a fresh submission and generate the FORM CCB 1 slip directly.',
    ],
  },
  {
    id: 'asset-verification',
    title: '9. Asset Verification',
    icon: ShieldCheck,
    route: '/asset-verification',
    summary: 'Officers verify assets declared by public officers.',
    steps: [
      'Open Asset Verification to see submitted declarants due for physical or documentary asset verification.',
      'Click Record Verification to log the result (Verified, Queried, or Cleared) and findings. This updates both the declarant and their latest active declaration.',
      'Click Schedule Verification Visit to jump to Visits pre-filled for that officer’s MDA.',
      'You can also record a verification anytime from Declarant View → Verification History.',
    ],
  },
  {
    id: 'visits',
    title: '10. Visits',
    icon: Activity,
    route: '/visits',
    summary: 'Scheduling and logging MDA compliance and verification visits.',
    steps: [
      'Open Visits and click Schedule Visit to assign an organization, date, purpose (Verification, Sensitization, Investigation, Follow-up), and team members.',
      'After the visit, update Status to Completed and record Outcome, Findings, Verified Count, Defaulted Count, and Follow-up Date.',
      'Use Upcoming, Overdue, and Completed tabs to track visit schedules, and export or print visit logs.',
    ],
  },
  {
    id: 'activities',
    title: '11. Activities',
    icon: ClipboardList,
    route: '/activities',
    summary: 'Recording state office sensitizations, trainings, meetings, and referrals.',
    steps: [
      'Open Activities and click Add Activity to record title, type, date, location, optional organization, attendees count, and outcome.',
      'Filter by type, status, or date range, and export or print activity summaries.',
      'All creates, updates, deletes, imports, and slip prints are automatically recorded in the Audit Trail.',
    ],
  },
  {
    id: 'reports',
    title: '12. Reports',
    icon: BarChart2,
    route: '/reports',
    summary: 'Generating printable and exportable management reports.',
    steps: [
      'Open Reports and choose a report type: MDA Compliance, Declarations Received, Defaulters List, Declaration Due (4-Year), Asset Verification, Visits, Activities, or Executive Summary.',
      'Apply Date Range, Organization, Category, and LGA filters, then click Generate.',
      'Click Export Excel to save a .xlsx workbook to your Downloads folder or Print Report for A4 landscape output.',
    ],
  },
  {
    id: 'import-export',
    title: '13. Import / Export Excel',
    icon: FileSpreadsheet,
    route: '/declarants',
    summary: 'Bulk importing Organizations and Declarants and exporting registers.',
    steps: [
      'Click Import Excel on Organizations or Declarants, then click Download Template.',
      'The .xlsx template is saved directly to your Windows Downloads folder (click Open Folder on the toast notification).',
      'Fill in the first sheet following the Instructions tab. Dates must use YYYY-MM-DD format (e.g., 2020-05-15).',
      'Upload the file to preview rows, check Skip Duplicates if desired, and click Import. Any invalid rows are listed by row number and reason.',
      'All Excel exports save directly to your Downloads folder and include all columns regardless of table column visibility.',
    ],
  },
  {
    id: 'users-roles',
    title: '14. Users & Roles',
    icon: UsersRound,
    route: '/settings',
    summary: 'Role-based access control and user account management.',
    steps: [
      'Director: Full access including License activation, Backup/Restore, State Code changes, Developer Info, and Voiding declarations.',
      'Admin: Manage users, settings, organizations, declarants, declarations, visits, activities, and voiding.',
      'Registry: Manage Organizations, Declarants, Declarations, and Declaration Due.',
      'Verification: Manage Asset Verification, Visits, and Activities.',
      'Viewer: Read-only access to view, search, print, and export data.',
    ],
  },
  {
    id: 'licensing',
    title: '15. License Activation, Renewal, Permanent & Reissue',
    icon: Key,
    route: '/license',
    summary: '30-day trial, annual renewals, permanent licenses, and PC replacement.',
    steps: [
      'New installations start with a 30-day full-featured trial.',
      'Open License, copy your Machine ID, and share it with your software vendor along with your State Code.',
      'Paste the signed license key or click Import from File (.lic / .txt) as Director to activate.',
      'State Enforcement: Licenses are bound to your configured State Code (e.g., NAS). A license for another state is rejected.',
      'Annual Licenses (1yr/2yr/3yr): Show banners at 30/7/1 days before expiry, allow a 14-day grace period, then switch to Read-Only mode (view/print/export/backup remain available) until renewed.',
      'Permanent Licenses (v1.x): Bound to this PC’s Machine ID, never expire, and never show renewal banners. If this PC is replaced or damaged, contact your software vendor with proof of PC retirement for a free permanent reissue.',
    ],
  },
  {
    id: 'backup-restore',
    title: '16. Backup & Restore',
    icon: Database,
    route: '/settings',
    summary: 'Protecting local SQLite data with offline backups and safe restore.',
    steps: [
      'Open Settings → Backup and click Backup Now. A timestamped .db backup is saved to your Downloads folder (and archived locally).',
      'Copy backup files regularly to an external USB drive or secure office storage.',
      'To restore (Director only), select a .db backup file and confirm. The app stages the restore safely, creates an automatic safety backup of the current database, and restarts to apply the restore without file locks.',
    ],
  },
  {
    id: 'troubleshooting',
    title: '17. Troubleshooting',
    icon: Wrench,
    route: '/settings',
    summary: 'Common issues and quick resolutions.',
    steps: [
      'Slip prints on 2 pages: In the print dialog, open More settings, set Margins to None, and turn off Headers and footers.',
      'License rejected with State Mismatch: Confirm your State Code in Settings → Office Settings matches the license issued by your software vendor.',
      'License rejected with Machine Mismatch: Send the exact Machine ID shown on the License page to your software vendor.',
      'App in Read-Only mode: Check the topbar license badge and open License to renew or activate a valid key.',
      'Downloaded file not found: All exports and templates save to your Windows Downloads folder; click "Open Folder" on the green toast notification.',
    ],
  },
];

const filteredSections = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  if (!q) return sections;
  return sections.filter((s) => {
    const hay = `${s.title} ${s.summary} ${s.steps.join(' ')} ${s.tip || ''}`.toLowerCase();
    return hay.includes(q);
  });
});

const devInfo = computed(() => {
  const s = settingsStore.settings || {};
  return {
    name: String(s.dev_name || '').trim(),
    company: String(s.dev_company || '').trim(),
    phone: String(s.dev_phone || '').trim(),
    email: String(s.dev_email || '').trim(),
    website: String(s.dev_website || '').trim(),
  };
});

const hasDevInfo = computed(() =>
  Boolean(devInfo.value.name || devInfo.value.company || devInfo.value.phone || devInfo.value.email || devInfo.value.website)
);

async function printManual() {
  const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
  const officeName = settingsStore.officeName || 'Code of Conduct Bureau, State Office';

  const sectionsHtml = filteredSections.value
    .map(
      (s) => `
      <div style="margin-bottom:14px; page-break-inside:avoid;">
        <h3 style="margin:0 0 4px 0; color:#14532D; font-size:12pt;">${s.title}</h3>
        <p style="margin:0 0 6px 0; color:#4b5563; font-size:9pt;">${s.summary}</p>
        <ol style="margin:0 0 4px 18px; padding:0; font-size:9.5pt;">
          ${s.steps.map((st) => `<li style="margin-bottom:3px;">${st}</li>`).join('')}
        </ol>
        ${s.tip ? `<p style="margin:4px 0 0 0; font-size:8.5pt; color:#14532D;"><strong>Note:</strong> ${s.tip}</p>` : ''}
      </div>`
    )
    .join('');

  const devHtml = hasDevInfo.value
    ? `<p style="margin-top:8px; font-size:9pt;"><strong>Developer / Support:</strong> ${[devInfo.value.company, devInfo.value.name, devInfo.value.phone, devInfo.value.email, devInfo.value.website].filter(Boolean).join(' · ')}</p>`
    : '';

  const html = `
    <div class="print-header">
      <h1>CODE OF CONDUCT BUREAU</h1>
      <p>${officeName}</p>
      <p><strong>CCB Asset Declaration — System Manual</strong> (${today})</p>
    </div>
    ${sectionsHtml}
    ${devHtml}
    <div class="print-footer">
      <span>CCB Asset Declaration v1.0.0 · Offline System Manual</span>
      <span>Printed: ${today} by ${authStore.user?.full_name || 'System'}</span>
    </div>
  `;

  await printHtml({ html, orientation: 'portrait' });
}

onMounted(async () => {
  await settingsStore.loadSettings();
});
</script>

<template>
  <div class="p-6 space-y-6 max-w-5xl mx-auto">
    <!-- Header -->
    <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold text-text-primary flex items-center gap-3">
          <BookOpen class="w-6 h-6 text-primary" />
          System Manual
        </h1>
        <p class="text-text-secondary mt-1">Offline operational guide for CCB Asset Declaration State Office</p>
      </div>
      <button @click="printManual" class="btn-secondary flex items-center gap-2">
        <Printer class="w-4 h-4" />
        Print Manual
      </button>
    </div>

    <!-- Search -->
    <div class="card p-4">
      <div class="relative">
        <Search class="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-text-secondary" />
        <input
          v-model="searchQuery"
          type="text"
          placeholder="Search manual topics (e.g. slip, Excel, license, backup, defaulters)..."
          class="input-field pl-10"
        />
      </div>
      <p class="text-xs text-text-secondary mt-2">
        Showing {{ filteredSections.length }} of {{ sections.length }} sections
      </p>
    </div>

    <!-- Quick Table of Contents -->
    <div v-if="!searchQuery" class="card p-4">
      <p class="text-xs font-semibold uppercase tracking-wider text-text-secondary mb-2">Quick Navigation</p>
      <div class="flex flex-wrap gap-2">
        <a
          v-for="s in sections"
          :key="s.id"
          :href="`#${s.id}`"
          class="px-2.5 py-1 rounded-lg bg-gray-100 hover:bg-primary hover:text-white text-xs font-medium text-text-primary transition-colors"
        >
          {{ s.title }}
        </a>
      </div>
    </div>

    <!-- Sections -->
    <div v-if="filteredSections.length === 0" class="card p-10 text-center text-text-secondary">
      No manual sections matched "{{ searchQuery }}".
    </div>

    <div v-else class="space-y-4">
      <section
        v-for="sec in filteredSections"
        :key="sec.id"
        :id="sec.id"
        class="card p-5 space-y-3"
      >
        <div class="flex items-start justify-between gap-3">
          <div class="flex items-center gap-3">
            <div class="w-9 h-9 rounded-lg bg-green-50 border border-green-200 flex items-center justify-center flex-shrink-0">
              <component :is="sec.icon" class="w-5 h-5 text-primary" />
            </div>
            <div>
              <h2 class="text-base font-bold text-text-primary">{{ sec.title }}</h2>
              <p class="text-xs text-text-secondary">{{ sec.summary }}</p>
            </div>
          </div>
          <router-link
            v-if="sec.route && sec.route !== '/login' && sec.route !== '/setup'"
            :to="sec.route"
            class="text-xs font-medium text-primary hover:underline shrink-0"
          >
            Open Page →
          </router-link>
        </div>

        <ol class="list-decimal list-inside space-y-1.5 text-sm text-text-primary pl-1">
          <li v-for="(step, idx) in sec.steps" :key="idx" class="leading-relaxed">{{ step }}</li>
        </ol>

        <div v-if="sec.tip" class="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start gap-2">
          <Info class="w-4 h-4 text-primary flex-shrink-0 mt-0.5" />
          <span>{{ sec.tip }}</span>
        </div>
      </section>
    </div>

    <!-- Developer / Support Footer -->
    <div class="card p-5 bg-gray-50 space-y-2">
      <h3 class="text-sm font-semibold text-text-primary">Developer &amp; Technical Support</h3>
      <p class="text-xs text-text-secondary">
        Contact your software developer/vendor for license activation, annual renewal, permanent license reissue, or PC replacement.
      </p>
      <div v-if="hasDevInfo" class="pt-1 text-xs text-text-primary flex flex-wrap gap-x-5 gap-y-1">
        <span v-if="devInfo.company"><strong>Company:</strong> {{ devInfo.company }}</span>
        <span v-if="devInfo.name"><strong>Developer:</strong> {{ devInfo.name }}</span>
        <span v-if="devInfo.phone"><strong>Phone / WhatsApp:</strong> {{ devInfo.phone }}</span>
        <span v-if="devInfo.email"><strong>Email:</strong> {{ devInfo.email }}</span>
        <span v-if="devInfo.website"><strong>Website:</strong> {{ devInfo.website }}</span>
      </div>
      <p v-else class="text-xs text-text-secondary italic">
        Vendor contact details can be configured by the Director in Settings → About.
      </p>
    </div>
  </div>
</template>
