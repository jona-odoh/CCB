<script setup lang="ts">
import { ref, onMounted, computed } from 'vue';
import { useRouter } from 'vue-router';
import { db } from '@/services/db';
import { useAuthStore } from '@/stores/auth';
import { useSettingsStore } from '@/stores/settings';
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
} from 'lucide-vue-next';

const router = useRouter();
const authStore = useAuthStore();
const settingsStore = useSettingsStore();

const isLoading = ref(false);
const stats = ref({
  totalMDAs: 0,
  totalDeclarants: 0,
  submittedCurrentYear: 0,
  notSubmitted: 0,
});
const complianceData = ref<any[]>([]);
const recentDeclarations = ref<any[]>([]);
const currentYear = new Date().getFullYear();

async function loadDashboardData(): Promise<void> {
  isLoading.value = true;
  try {
    // Load stats
    const [
      mdaCount,
      declarantCount,
      submittedCount,
      notSubmittedCount,
    ] = await Promise.all([
      db.selectOne(`SELECT COUNT(*) as count FROM organizations WHERE deleted_at IS NULL`),
      db.selectOne(`SELECT COUNT(*) as count FROM declarants WHERE deleted_at IS NULL`),
      db.selectOne(
        `SELECT COUNT(*) as count FROM declarations WHERE strftime('%Y', date_submitted) = ?`,
        [currentYear.toString()]
      ),
      db.selectOne(
        `SELECT COUNT(*) as count FROM declarants WHERE status = 'not_submitted' AND deleted_at IS NULL`
      ),
    ]);

    stats.value = {
      totalMDAs: mdaCount?.count || 0,
      totalDeclarants: declarantCount?.count || 0,
      submittedCurrentYear: submittedCount?.count || 0,
      notSubmitted: notSubmittedCount?.count || 0,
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
        dec.slip_number,
        dec.date_submitted,
        dec.declaration_type,
        dec.received_by_name,
        d.full_name as declarant_name,
        o.name as organization_name
      FROM declarations dec
      JOIN declarants d ON d.id = dec.declarant_id
      JOIN organizations o ON o.id = dec.organization_id
      ORDER BY dec.date_submitted DESC
      LIMIT 10
    `);
    recentDeclarations.value = recent;
  } catch (error) {
    console.error('Failed to load dashboard:', error);
  } finally {
    isLoading.value = false;
  }
}

function formatDate(dateStr: string): string {
  if (!dateStr) return '';
  return new Date(dateStr + 'T00:00:00').toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function getStatusClass(status: string): string {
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

function getComplianceColor(rate: number): string {
  if (rate >= 80) return 'bg-green-500';
  if (rate >= 50) return 'bg-amber-500';
  return 'bg-red-500';
}

onMounted(async () => {
  await settingsStore.loadSettings();
  await loadDashboardData();
});
</script>

<template>
  <div class="p-6 space-y-6">
    <!-- Page Header -->
    <div class="flex items-center justify-between">
      <div>
        <h1 class="text-2xl font-bold text-text-primary">Dashboard</h1>
        <p class="text-text-secondary mt-1">Overview of CCB Kogi State Office compliance status</p>
      </div>
      <div class="flex items-center gap-2">
        <span class="text-sm text-text-secondary">As of</span>
        <span class="text-sm font-medium text-text-primary">{{ new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' }) }}</span>
      </div>
    </div>

    <!-- Stat Cards -->
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      <div class="card p-5">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Total MDAs</p>
            <p class="text-3xl font-bold text-text-primary mt-1">{{ stats.totalMDAs }}</p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-green-100 flex items-center justify-center">
            <Building2 class="w-6 h-6 text-primary" />
          </div>
        </div>
      </div>

      <div class="card p-5">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Total Declarants</p>
            <p class="text-3xl font-bold text-text-primary mt-1">{{ stats.totalDeclarants }}</p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-blue-100 flex items-center justify-center">
            <Users class="w-6 h-6 text-blue-600" />
          </div>
        </div>
      </div>

      <div class="card p-5">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Submitted ({{ currentYear }})</p>
            <p class="text-3xl font-bold text-text-primary mt-1">{{ stats.submittedCurrentYear }}</p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-emerald-100 flex items-center justify-center">
            <CheckCircle2 class="w-6 h-6 text-emerald-600" />
          </div>
        </div>
      </div>

      <div class="card p-5">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Not Submitted / Defaulters</p>
            <p class="text-3xl font-bold text-red-600 mt-1">{{ stats.notSubmitted }}</p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-red-100 flex items-center justify-center">
            <AlertTriangle class="w-6 h-6 text-red-600" />
          </div>
        </div>
      </div>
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
          <router-link to="/organizations" class="btn-secondary w-full justify-start gap-3" custom>
            <Building2 class="w-5 h-5" />
            <span>Add MDA</span>
          </router-link>
          <router-link to="/declarants" class="btn-secondary w-full justify-start gap-3" custom>
            <Users class="w-5 h-5" />
            <span>Add Declarant</span>
          </router-link>
          <router-link to="/declarations" class="btn-secondary w-full justify-start gap-3" custom>
            <FileText class="w-5 h-5" />
            <span>Receive Declaration</span>
          </router-link>
          <router-link to="/defaulters" class="btn-secondary w-full justify-start gap-3" custom>
            <AlertTriangle class="w-5 h-5" />
            <span>View Defaulters</span>
          </router-link>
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
              <th>Slip Number</th>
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
              <td class="font-mono text-sm text-primary">{{ decl.slip_number }}</td>
              <td>{{ decl.declarant_name }}</td>
              <td class="hidden md:table-cell">{{ decl.organization_name }}</td>
              <td class="capitalize">{{ decl.declaration_type }}</td>
              <td>{{ formatDate(decl.date_submitted) }}</td>
              <td>{{ decl.received_by_name }}</td>
              <td>
                <button
                  class="btn-ghost p-1.5 text-primary hover:bg-green-50"
                  @click="router.push({ name: 'Declarations', query: { reprint: decl.slip_number } })"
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