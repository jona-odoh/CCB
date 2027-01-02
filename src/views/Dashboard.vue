<script setup>
import { ref, onMounted, computed } from 'vue';
import { useRouter } from 'vue-router';
import { db } from '@/services/db';
import { useAuthStore } from '@/stores/auth';
import { useSettingsStore } from '@/stores/settings';
import { useLicenseStore } from '@/stores/license';
import { toast } from '@/composables/useToast';
import { formatTypeLabel } from '@/utils/labels';
import DataTable from '@/components/DataTable.vue';
import {
  Building2,
  Users,
  CheckCircle2,
  AlertTriangle,
  Plus,
  FileText,
  TrendingUp,
  Clock,
  Eye,
  Search,
  ArrowRight,
  UserCheck,
  Calendar,
  MapPin,
  ClipboardList,
  Download,
  Shield,
  X,
} from 'lucide-vue-next';

const router = useRouter();
const authStore = useAuthStore();
const settingsStore = useSettingsStore();
const licenseStore = useLicenseStore();

const backupReminderDismissed = ref(sessionStorage.getItem('ccb_backup_reminder_dismissed') === '1');
const monthlyTrend = ref([]);

const showBackupReminder = computed(() => {
  if (backupReminderDismissed.value) return false;
  if (!authStore.isAdmin) return false;
  const lastBackup = settingsStore.settings?.last_backup_at;
  if (!lastBackup) return true;
  const diffDays = (Date.now() - new Date(String(lastBackup).replace(' ', 'T')).getTime()) / 86400000;
  return diffDays >= 7;
});

function dismissBackupReminder() {
  backupReminderDismissed.value = true;
  sessionStorage.setItem('ccb_backup_reminder_dismissed', '1');
}

const showLicenseBanner = computed(() => {
  const st = licenseStore.state;
  if (!st) return false;
  if (st.readOnly || st.type === 'grace' || st.type === 'expired' || st.type === 'invalid') return true;
  if (st.permanent) return false;
  if (st.type === 'licensed' && st.daysRemaining <= 30) return true;
  if (st.type === 'trial' && st.daysRemaining <= 7) return true;
  return false;
});

function navigateToDefaulters() {
  router.push({ name: 'Defaulters' });
}

function navigateToOrganizations() {
  router.push({ name: 'Organizations' });
}

function navigateToDeclarants() {
  router.push({ name: 'Declarants' });
}

function navigateToDeclarations() {
  router.push({ name: 'Declarations' });
}

const isLoading = ref(false);
const stats = ref({
  totalMDAs: 0,
  totalDeclarants: 0,
  submittedCurrentYear: 0,
  notSubmitted: 0,
  declarationDue: 0,
  upcomingVisits: 0,
});
const complianceData = ref([]);
const recentDeclarations = ref([]);
const currentYear = new Date().getFullYear();

async function loadDashboardData() {
  isLoading.value = true;
  try {
    // Load stats
    const [
      mdaCount,
      declarantCount,
      submittedCount,
      notSubmittedCount,
      declarationDueCount,
      upcomingVisitsCount,
    ] = await Promise.all([
      db.selectOne(`SELECT COUNT(*) as count FROM organizations WHERE deleted_at IS NULL`),
      db.selectOne(`SELECT COUNT(*) as count FROM declarants WHERE deleted_at IS NULL`),
      db.selectOne(
        `SELECT COUNT(*) as count FROM declarations WHERE strftime('%Y', date_submitted) = ? AND COALESCE(is_void, 0) = 0`,
        [currentYear.toString()]
      ),
      db.selectOne(
        `SELECT COUNT(*) as count FROM declarants d
         JOIN organizations o ON o.id = d.organization_id
         WHERE d.deleted_at IS NULL AND o.deleted_at IS NULL
           AND d.date_due_for_declaration IS NOT NULL
           AND d.date_due_for_declaration != ''
           AND d.date_due_for_declaration <= date('now')
           AND (
             d.status = 'not_submitted'
             OR NOT EXISTS (
               SELECT 1 FROM declarations dec2
               WHERE dec2.declarant_id = d.id
                 AND COALESCE(dec2.is_void, 0) = 0
                 AND dec2.next_due_date IS NOT NULL
                 AND dec2.next_due_date > date('now')
             )
           )`
      ),
      db.selectOne(
        `SELECT COUNT(*) as count FROM declarants d
         JOIN organizations o ON o.id = d.organization_id
         WHERE d.deleted_at IS NULL AND o.deleted_at IS NULL
           AND COALESCE(
             (SELECT dec.next_due_date
                FROM declarations dec
               WHERE dec.declarant_id = d.id AND COALESCE(dec.is_void, 0) = 0
               ORDER BY dec.date_submitted DESC, dec.created_at DESC
               LIMIT 1),
             d.date_due_for_declaration
           ) IS NOT NULL
           AND COALESCE(
             (SELECT dec.next_due_date
                FROM declarations dec
               WHERE dec.declarant_id = d.id AND COALESCE(dec.is_void, 0) = 0
               ORDER BY dec.date_submitted DESC, dec.created_at DESC
               LIMIT 1),
             d.date_due_for_declaration
           ) != ''
           AND COALESCE(
             (SELECT dec.next_due_date
                FROM declarations dec
               WHERE dec.declarant_id = d.id AND COALESCE(dec.is_void, 0) = 0
               ORDER BY dec.date_submitted DESC, dec.created_at DESC
               LIMIT 1),
             d.date_due_for_declaration
           ) <= date('now', '+90 days')
           AND COALESCE(
             (SELECT dec.declaration_type
                FROM declarations dec
               WHERE dec.declarant_id = d.id AND COALESCE(dec.is_void, 0) = 0
               ORDER BY dec.date_submitted DESC, dec.created_at DESC
               LIMIT 1),
             ''
           ) != 'exit'`
      ),
      db.selectOne(
        `SELECT COUNT(*) as count FROM visits
         WHERE visit_date >= date('now')
           AND status IN ('planned', 'in_progress')`
      ),
    ]);

    stats.value = {
      totalMDAs: mdaCount?.count || 0,
      totalDeclarants: declarantCount?.count || 0,
      submittedCurrentYear: submittedCount?.count || 0,
      notSubmitted: notSubmittedCount?.count || 0,
      declarationDue: declarationDueCount?.count || 0,
      upcomingVisits: upcomingVisitsCount?.count || 0,
    };

    // Compliance by MDA (Top 10)
    const compliance = await db.select(`
      SELECT
        o.id,
        o.name,
        COUNT(d.id) as total_declarants,
        SUM(CASE WHEN d.status = 'submitted' THEN 1 ELSE 0 END) as submitted_count,
        CASE WHEN COUNT(d.id) > 0
          THEN ROUND(SUM(CASE WHEN d.status = 'submitted' THEN 1 ELSE 0 END) * 100.0 / COUNT(d.id), 1)
          ELSE 0 END as compliance_rate
      FROM organizations o
      LEFT JOIN declarants d ON d.organization_id = o.id AND d.deleted_at IS NULL
      WHERE o.deleted_at IS NULL
      GROUP BY o.id, o.name
      HAVING total_declarants > 0
      ORDER BY compliance_rate ASC, total_declarants DESC
      LIMIT 10
    `);
    complianceData.value = compliance;

    // Recent declarations
    const recent = await db.select(`
      SELECT
        dec.id,
        COALESCE(dec.reference_no, dec.slip_number) as reference_no,
        dec.date_submitted,
        dec.declaration_type,
        dec.received_by_name,
        d.full_name as declarant_name,
        o.name as organization_name
      FROM declarations dec
      JOIN declarants d ON d.id = dec.declarant_id
      JOIN organizations o ON o.id = dec.organization_id
      WHERE COALESCE(dec.is_void, 0) = 0
      ORDER BY dec.date_submitted DESC
      LIMIT 10
    `);
    recentDeclarations.value = recent;

    // Monthly submission trend for current year
    const monthRows = await db.select(
      `SELECT strftime('%m', date_submitted) as month, COUNT(*) as count
       FROM declarations
       WHERE strftime('%Y', date_submitted) = ?
         AND COALESCE(is_void, 0) = 0
       GROUP BY month
       ORDER BY month`,
      [currentYear.toString()]
    );
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const map = {};
    for (const r of monthRows) map[r.month] = r.count;
    const maxCount = Math.max(...Object.values(map), 1);
    monthlyTrend.value = monthNames.map((label, idx) => {
      const key = String(idx + 1).padStart(2, '0');
      const count = map[key] || 0;
      return { label, count, pct: Math.round((count / maxCount) * 100) };
    });
  } catch (error) {
    console.error('Failed to load dashboard:', error);
    toast.error('Failed to load dashboard data: ' + String(error?.message || error));
  } finally {
    isLoading.value = false;
  }
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  return new Date(dateStr + 'T00:00:00').toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function getStatusClass(status) {
  switch (status) {
    case 'submitted': return 'bg-status-submitted-bg text-status-submitted-text';
    case 'verified': return 'bg-status-verified-bg text-status-verified-text';
    case 'not_submitted': return 'bg-status-not_submitted-bg text-status-not_submitted-text';
    case 'overdue': return 'bg-status-overdue-bg text-status-overdue-text';
    case 'queried': return 'bg-status-queried-bg text-status-queried-text';
    case 'cleared': return 'bg-status-cleared-bg text-status-cleared-text';
    default: return 'bg-gray-100 text-gray-600';
  }
}

function getComplianceColor(rate) {
  if (rate >= 80) return 'bg-green-500';
  if (rate >= 50) return 'bg-amber-500';
  return 'bg-red-500';
}

onMounted(async () => {
  await settingsStore.loadSettings();
  await licenseStore.refresh();
  await loadDashboardData();
});
</script>

<template>
  <div class="p-6 space-y-6">
    <!-- Page Header -->
    <div class="flex items-center justify-between">
      <div>
        <h1 class="text-2xl font-bold text-text-primary">Dashboard</h1>
        <p class="text-text-secondary mt-1">Overview of CCB State Office compliance status</p>
      </div>
      <div class="flex items-center gap-2">
        <span class="text-sm text-text-secondary">As of</span>
        <span class="text-sm font-medium text-text-primary">{{ new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' }) }}</span>
      </div>
    </div>

    <!-- License / Grace / Read-Only Banner -->
    <div
      v-if="showLicenseBanner"
      :class="[
        'p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3',
        licenseStore.isReadOnly
          ? 'bg-red-50 border-red-300 text-red-900'
          : 'bg-amber-50 border-amber-300 text-amber-900'
      ]"
    >
      <div class="flex items-center gap-3">
        <Shield class="w-5 h-5 flex-shrink-0" :class="licenseStore.isReadOnly ? 'text-red-600' : 'text-amber-600'" />
        <div>
          <p class="font-semibold text-sm">{{ licenseStore.state?.label }}</p>
          <p class="text-xs opacity-90">{{ licenseStore.state?.bannerMessage }}</p>
        </div>
      </div>
      <router-link
        v-if="authStore.isAdmin"
        to="/license"
        class="btn-primary text-xs px-3 py-1.5 self-start sm:self-auto"
      >
        Manage License
      </router-link>
    </div>

    <!-- 7-Day Backup Reminder Banner -->
    <div
      v-if="showBackupReminder"
      class="p-4 rounded-xl border bg-blue-50 border-blue-200 text-blue-900 flex items-center justify-between gap-3"
    >
      <div class="flex items-center gap-3">
        <Download class="w-5 h-5 text-blue-600 flex-shrink-0" />
        <p class="text-sm">
          <strong>Backup Reminder:</strong>
          {{ settingsStore.settings?.last_backup_at ? 'It has been more than 7 days since your last database backup.' : 'No database backup has been recorded yet.' }}
        </p>
      </div>
      <div class="flex items-center gap-2">
        <router-link to="/settings?tab=backup" class="btn-secondary text-xs px-3 py-1.5">
          Backup Now
        </router-link>
        <button @click="dismissBackupReminder" class="p-1 rounded hover:bg-blue-100" title="Dismiss for this session">
          <X class="w-4 h-4" />
        </button>
      </div>
    </div>

    <!-- Stat Cards -->
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4">
      <router-link to="/organizations" class="card p-5 hover:shadow-lg transition-shadow cursor-pointer block">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Total MDAs</p>
            <p class="text-3xl font-bold text-text-primary mt-1">{{ stats.totalMDAs }}</p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-green-100 flex items-center justify-center">
            <Building2 class="w-6 h-6 text-primary" />
          </div>
        </div>
        <div class="flex items-center gap-1 mt-3 text-sm text-text-secondary">
          <ArrowRight class="w-4 h-4" />
          <span>View MDAs</span>
        </div>
      </router-link>

      <router-link to="/declarants" class="card p-5 hover:shadow-lg transition-shadow cursor-pointer block">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Total Declarants</p>
            <p class="text-3xl font-bold text-text-primary mt-1">{{ stats.totalDeclarants }}</p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-blue-100 flex items-center justify-center">
            <Users class="w-6 h-6 text-blue-600" />
          </div>
        </div>
        <div class="flex items-center gap-1 mt-3 text-sm text-text-secondary">
          <ArrowRight class="w-4 h-4" />
          <span>View Declarants</span>
        </div>
      </router-link>

      <router-link to="/declarations" class="card p-5 hover:shadow-lg transition-shadow cursor-pointer block">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Submitted ({{ currentYear }})</p>
            <p class="text-3xl font-bold text-text-primary mt-1">{{ stats.submittedCurrentYear }}</p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-emerald-100 flex items-center justify-center">
            <CheckCircle2 class="w-6 h-6 text-emerald-600" />
          </div>
        </div>
        <div class="flex items-center gap-1 mt-3 text-sm text-text-secondary">
          <ArrowRight class="w-4 h-4" />
          <span>View Declarations</span>
        </div>
      </router-link>

      <router-link to="/defaulters" class="card p-5 hover:shadow-lg transition-shadow cursor-pointer block">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Not Submitted / Defaulters</p>
            <p class="text-3xl font-bold text-red-600 mt-1">{{ stats.notSubmitted }}</p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-red-100 flex items-center justify-center">
            <AlertTriangle class="w-6 h-6 text-red-600" />
          </div>
        </div>
        <div class="flex items-center gap-1 mt-3 text-sm text-text-secondary">
          <ArrowRight class="w-4 h-4" />
          <span>View Defaulters</span>
        </div>
      </router-link>

      <router-link to="/declaration-due" class="card p-5 hover:shadow-lg transition-shadow cursor-pointer block">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Declaration Due (4-Year)</p>
            <p class="text-3xl font-bold text-blue-600 mt-1">{{ stats.declarationDue }}</p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-blue-100 flex items-center justify-center">
            <Clock class="w-6 h-6 text-blue-600" />
          </div>
        </div>
        <div class="flex items-center gap-1 mt-3 text-sm text-text-secondary">
          <ArrowRight class="w-4 h-4" />
          <span>View Due</span>
        </div>
      </router-link>

      <router-link to="/visits" class="card p-5 hover:shadow-lg transition-shadow cursor-pointer block">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Upcoming Visits</p>
            <p class="text-3xl font-bold text-primary mt-1">{{ stats.upcomingVisits }}</p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-purple-100 flex items-center justify-center">
            <Calendar class="w-6 h-6 text-purple-600" />
          </div>
        </div>
        <div class="flex items-center gap-1 mt-3 text-sm text-text-secondary">
          <ArrowRight class="w-4 h-4" />
          <span>View Visits</span>
        </div>
      </router-link>
    </div>

    <!-- Second Row -->
    <div class="grid grid-cols-1 lg:grid-cols-[2fr_1fr] gap-6">
      <!-- Compliance by MDA -->
      <div class="card">
        <div class="p-4 border-b border-border flex items-center justify-between">
          <h2 class="text-lg font-semibold text-text-primary">Compliance by MDA (Bottom 10)</h2>
          <router-link to="/defaulters" class="btn-ghost text-sm">
            View All Defaulters
          </router-link>
        </div>
        <div class="p-4">
          <div v-if="isLoading" class="space-y-3">
            <div v-for="i in 5" :key="i" class="h-12 animate-pulse bg-gray-100 rounded" />
          </div>
          <div v-else-if="complianceData.length === 0" class="text-center py-8 text-text-secondary">
            <Building2 class="w-12 h-12 mx-auto text-gray-300 mb-2" />
            <p>No MDA data available</p>
          </div>
          <div v-else class="space-y-3">
            <div
              v-for="(mda, index) in complianceData"
              :key="mda.id"
              class="flex items-center gap-4"
            >
              <span class="w-6 text-center text-sm font-medium text-text-secondary">{{ index + 1 }}</span>
              <div class="flex-1 min-w-0">
                <p class="text-sm font-medium text-text-primary truncate">{{ mda.name }}</p>
                <p class="text-xs text-text-secondary">
                  {{ mda.total_declarants }} declarants · {{ mda.submitted_count }} submitted
                </p>
              </div>
              <div class="w-32">
                <div class="h-2 bg-gray-100 rounded-full overflow-hidden">
                  <div
                    class="h-full transition-all duration-500"
                    :class="getComplianceColor(mda.compliance_rate)"
                    :style="{ width: mda.compliance_rate + '%' }"
                  />
                </div>
              </div>
              <span class="w-12 text-right text-sm font-medium" :class="mda.compliance_rate >= 80 ? 'text-green-600' : mda.compliance_rate >= 50 ? 'text-amber-600' : 'text-red-600'">
                {{ mda.compliance_rate }}%
              </span>
            </div>
          </div>
        </div>
      </div>

      <!-- Quick Actions -->
      <div class="card">
        <div class="p-4 border-b border-border">
          <h2 class="text-lg font-semibold text-text-primary">Quick Actions</h2>
        </div>
        <div class="p-4 space-y-3">
          <router-link v-if="authStore.isRegistry" to="/organizations" class="btn-secondary w-full flex items-center justify-start gap-3">
            <Building2 class="w-5 h-5" />
            <span>Add MDA</span>
          </router-link>
          <router-link v-if="authStore.isRegistry" to="/declarants" class="btn-secondary w-full flex items-center justify-start gap-3">
            <Users class="w-5 h-5" />
            <span>Add Declarant</span>
          </router-link>
          <router-link v-if="authStore.isRegistry" to="/declarations" class="btn-secondary w-full flex items-center justify-start gap-3">
            <FileText class="w-5 h-5" />
            <span>Receive Declaration</span>
          </router-link>
          <router-link to="/defaulters" class="btn-secondary w-full flex items-center justify-start gap-3">
            <AlertTriangle class="w-5 h-5" />
            <span>View Defaulters</span>
          </router-link>
          <router-link v-if="authStore.isVerification" to="/visits" class="btn-secondary w-full flex items-center justify-start gap-3">
            <Calendar class="w-5 h-5" />
            <span>Schedule Visit</span>
          </router-link>
          <router-link v-if="authStore.isVerification" to="/asset-verification" class="btn-secondary w-full flex items-center justify-start gap-3">
            <UserCheck class="w-5 h-5" />
            <span>Asset Verification</span>
          </router-link>
          <router-link v-if="authStore.isVerification" to="/activities" class="btn-secondary w-full flex items-center justify-start gap-3">
            <ClipboardList class="w-5 h-5" />
            <span>Add Activity</span>
          </router-link>
        </div>
      </div>
    </div>

    <!-- Monthly Submission Trend -->
    <div class="card p-5">
      <div class="flex items-center justify-between mb-4">
        <h2 class="text-lg font-semibold text-text-primary flex items-center gap-2">
          <TrendingUp class="w-5 h-5 text-primary" />
          Monthly Declarations Submitted ({{ currentYear }})
        </h2>
        <span class="text-sm text-text-secondary">Total: {{ stats.submittedCurrentYear }}</span>
      </div>
      <div class="grid grid-cols-12 gap-2 items-end h-32 pt-4">
        <div v-for="m in monthlyTrend" :key="m.label" class="flex flex-col items-center gap-1 h-full justify-end">
          <span class="text-xs font-medium text-text-secondary">{{ m.count || '' }}</span>
          <div class="w-full bg-gray-100 rounded-t flex items-end h-20 overflow-hidden">
            <div
              class="w-full bg-primary rounded-t transition-all duration-300"
              :style="{ height: (m.count > 0 ? Math.max(m.pct, 8) : 0) + '%' }"
            />
          </div>
          <span class="text-[11px] text-text-secondary">{{ m.label }}</span>
        </div>
      </div>
    </div>

    <!-- Recent Declarations -->
    <div class="card">
      <div class="p-4 border-b border-border flex items-center justify-between">
        <h2 class="text-lg font-semibold text-text-primary">Recent Declarations</h2>
        <router-link to="/declarations" class="btn-ghost text-sm">
          View All
        </router-link>
      </div>
      <div class="overflow-x-auto">
        <table class="table">
          <thead>
            <tr>
              <th class="w-8"></th>
              <th>Reference No</th>
              <th>Declarant</th>
              <th>MDA</th>
              <th>Type</th>
              <th>Date Submitted</th>
              <th>Received By</th>
              <th class="w-24">Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="isLoading" v-for="i in 3" :key="i" class="animate-pulse">
              <td colspan="8"><div class="h-12 bg-gray-100" /></td>
            </tr>
            <tr v-else-if="recentDeclarations.length === 0">
              <td colspan="8" class="px-4 py-8 text-center text-text-secondary">
                <FileText class="w-12 h-12 mx-auto text-gray-300 mb-2" />
                <p>No recent declarations</p>
              </td>
            </tr>
            <tr v-else v-for="decl in recentDeclarations" :key="decl.id">
              <td>
                <span :class="['status-pill', getStatusClass('submitted')]">Submitted</span>
              </td>
              <td class="font-mono text-sm text-primary">{{ decl.reference_no }}</td>
              <td>{{ decl.declarant_name }}</td>
              <td class="hidden md:table-cell">{{ decl.organization_name }}</td>
              <td>{{ formatTypeLabel(decl.declaration_type) }}</td>
              <td>{{ formatDate(decl.date_submitted) }}</td>
              <td>{{ decl.received_by_name }}</td>
              <td>
                <button
                  class="btn-ghost p-1.5 text-primary hover:bg-green-50"
                  @click="router.push({ name: 'Declarations', query: { reprint: decl.reference_no } })"
                  title="Reprint Slip"
                >
                  <Eye class="w-4 h-4" />
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>