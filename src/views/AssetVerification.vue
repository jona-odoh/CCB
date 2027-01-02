<script setup>
import { ref, onMounted, computed } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { invoke } from '@tauri-apps/api/core';
import { useAuthStore } from '@/stores/auth';
import { useLicenseStore } from '@/stores/license';
import { db } from '@/services/db';
import { toast } from '@/composables/useToast';
import { formatStatusLabel } from '@/utils/labels';
import { printHtml } from '@/services/print';
import { saveWorkbook } from '@/services/files';
import { useSettingsStore } from '@/stores/settings';
import * as XLSX from 'xlsx';
import DataTable from '@/components/DataTable.vue';
import Modal from '@/components/Modal.vue';
import {
  AlertTriangle,
  Search,
  Download,
  Printer,
  Eye,
  Clock,
  UserCheck,
  Building2,
  CalendarPlus,
} from 'lucide-vue-next';

const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();
const settingsStore = useSettingsStore();
const licenseStore = useLicenseStore();
const canManage = computed(
  () => (authStore.isAdmin || authStore.isDirector || authStore.isVerification) && !licenseStore.isReadOnly
);

const isLoading = ref(false);
const searchQuery = ref('');
const orgFilter = ref('');
const cycleFilter = ref('');
const categoryFilter = ref('');
const lgaFilter = ref('');
const statusFilter = ref('');
const organizations = ref([]);
const dueForVerification = ref([]);
const years = ref([]);
const availableLgas = ref([]);

const showVerifyModal = ref(false);
const verifyingDeclarant = ref(null);
const isVerifying = ref(false);
const verifyForm = ref({
  result: 'verified',
  notes: '',
});

const columns = [
  { key: 'latest_reference_no', label: 'Reference No.', sortable: true },
  { key: 'full_name', label: 'Declarant', sortable: true },
  { key: 'organization_name', label: 'Organization', sortable: true },
  { key: 'next_verification_due', label: 'Next Verification', sortable: true },
  { key: 'last_verification_date', label: 'Last Verified', sortable: true },
  { key: 'days_overdue', label: 'Overdue', sortable: true },
  { key: 'status', label: 'Status', sortable: true },
  { key: 'actions', label: 'Actions', sortable: false },
];

async function loadData() {
  isLoading.value = true;
  try {
    const [orgs, yearRows, lgaRows] = await Promise.all([
      db.select(`SELECT id, name FROM organizations WHERE deleted_at IS NULL ORDER BY name`),
      db.select(`SELECT DISTINCT declaration_cycle_year FROM declarants WHERE deleted_at IS NULL AND declaration_cycle_year IS NOT NULL ORDER BY declaration_cycle_year DESC`),
      db.select(`SELECT DISTINCT lga FROM organizations WHERE deleted_at IS NULL AND lga IS NOT NULL AND lga != '' ORDER BY lga`),
    ]);
    organizations.value = orgs;
    years.value = yearRows.map((r) => r.declaration_cycle_year).filter(Boolean);
    availableLgas.value = lgaRows.map((r) => r.lga);

    let sql = `
      SELECT
        d.*,
        o.name as organization_name,
        o.category as organization_category,
        o.lga as organization_lga,
        (
          SELECT COALESCE(decl.reference_no, decl.slip_number)
          FROM declarations decl
          WHERE decl.declarant_id = d.id
            AND COALESCE(decl.is_void, 0) = 0
          ORDER BY decl.date_submitted DESC, decl.created_at DESC
          LIMIT 1
        ) as latest_reference_no,
        (
          SELECT MAX(date_submitted)
          FROM declarations decl
          WHERE decl.declarant_id = d.id
            AND COALESCE(decl.is_void, 0) = 0
        ) as last_declaration_date
      FROM declarants d
      JOIN organizations o ON o.id = d.organization_id
      WHERE d.deleted_at IS NULL AND o.deleted_at IS NULL
        AND d.status IN ('submitted', 'verified')
        AND (
          (d.next_verification_due IS NOT NULL AND d.next_verification_due != '' AND d.next_verification_due <= date('now'))
          OR (
            (d.next_verification_due IS NULL OR d.next_verification_due = '')
            AND d.last_verification_date IS NOT NULL
            AND d.last_verification_date != ''
            AND date(d.last_verification_date, '+4 years') <= date('now')
          )
          OR (
            (d.next_verification_due IS NULL OR d.next_verification_due = '')
            AND (d.last_verification_date IS NULL OR d.last_verification_date = '')
            AND EXISTS (
              SELECT 1 FROM declarations dec_v
              WHERE dec_v.declarant_id = d.id
                AND COALESCE(dec_v.is_void, 0) = 0
                AND date(dec_v.date_submitted, '+4 years') <= date('now')
            )
            AND NOT EXISTS (
              SELECT 1 FROM declarations dec_r
              WHERE dec_r.declarant_id = d.id
                AND COALESCE(dec_r.is_void, 0) = 0
                AND date(dec_r.date_submitted, '+4 years') > date('now')
            )
          )
        )
    `;
    const params = [];

    if (searchQuery.value) {
      sql += ` AND (d.full_name LIKE ? OR d.staff_id LIKE ? OR o.name LIKE ? OR EXISTS (SELECT 1 FROM declarations dec_s WHERE dec_s.declarant_id = d.id AND COALESCE(dec_s.is_void, 0) = 0 AND (dec_s.reference_no LIKE ? OR dec_s.slip_number LIKE ?)))`;
      params.push(`%${searchQuery.value}%`, `%${searchQuery.value}%`, `%${searchQuery.value}%`, `%${searchQuery.value}%`, `%${searchQuery.value}%`);
    }
    if (orgFilter.value) {
      sql += ` AND d.organization_id = ?`;
      params.push(orgFilter.value);
    }
    if (cycleFilter.value) {
      sql += ` AND d.declaration_cycle_year = ?`;
      params.push(cycleFilter.value);
    }
    if (categoryFilter.value) {
      sql += ` AND o.category = ?`;
      params.push(categoryFilter.value);
    }
    if (lgaFilter.value) {
      sql += ` AND o.lga = ?`;
      params.push(lgaFilter.value);
    }
    if (statusFilter.value) {
      sql += ` AND d.status = ?`;
      params.push(statusFilter.value);
    }

    sql += ` ORDER BY
      CASE WHEN d.next_verification_due IS NULL THEN 0 ELSE 1 END,
      d.next_verification_due ASC NULLS FIRST,
      d.last_verification_date ASC NULLS FIRST,
      o.name, d.full_name`;

    const rows = await db.select(sql, params);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    dueForVerification.value = rows.map((d) => {
      let daysOverdue = 0;
      let isOverdue = false;
      if (d.next_verification_due) {
        const dueDate = new Date(d.next_verification_due + 'T00:00:00');
        daysOverdue = Math.floor((today - dueDate) / 86400000);
        isOverdue = daysOverdue > 0;
      } else if (d.last_verification_date) {
        const lastVerified = new Date(d.last_verification_date + 'T00:00:00');
        const nextDue = new Date(lastVerified);
        nextDue.setFullYear(lastVerified.getFullYear() + 4);
        daysOverdue = Math.floor((today - nextDue) / 86400000);
        isOverdue = daysOverdue > 0;
      }
      return {
        ...d,
        days_overdue: Math.max(0, daysOverdue),
        is_overdue: isOverdue,
      };
    });
  } catch (error) {
    console.error('Failed to load asset verification list:', error);
    toast.error('Failed to load asset verification list: ' + String(error?.message || error));
  } finally {
    isLoading.value = false;
  }
}

function viewDeclarant(declarantId) {
  router.push(`/declarants/${declarantId}`);
}

function scheduleVisitForOrg(row) {
  router.push({
    path: '/visits',
    query: { organization: row.organization_id, purpose: 'verification' },
  });
}

function openVerifyModal(declarant) {
  verifyingDeclarant.value = declarant;
  verifyForm.value = { result: 'verified', notes: '' };
  showVerifyModal.value = true;
}

async function handleVerify() {
  if (!verifyingDeclarant.value || isVerifying.value) return;
  isVerifying.value = true;
  try {
    const res = await invoke('record_verification', {
      input: {
        declarant_id: verifyingDeclarant.value.id,
        result: verifyForm.value.result,
        notes: verifyForm.value.notes || '',
        verified_date: db.todayISO(),
        verified_by_user_id: authStore.user?.id || null,
        verified_by_name: authStore.user?.full_name || 'System',
        user_role: authStore.userRole,
      },
    });
    showVerifyModal.value = false;
    verifyingDeclarant.value = null;
    toast.success(`Asset verification recorded (${formatStatusLabel(verifyForm.value.result)}). Next verification: ${formatDate(res.next_verification_due)}`);
    await loadData();
  } catch (error) {
    console.error('Failed to record asset verification:', error);
    toast.error('Failed to record asset verification: ' + String(error?.message || error));
  } finally {
    isVerifying.value = false;
  }
}

async function exportAssetVerification() {
  if (dueForVerification.value.length === 0) {
    toast.warning('No records to export');
    return;
  }
  const data = dueForVerification.value.map((d) => ({
    'Reference No.': d.latest_reference_no || '',
    'Full Name': d.full_name,
    'Staff ID': d.staff_id || '',
    'Rank': d.rank || '',
    'Organization': d.organization_name,
    'Category': d.organization_category || '',
    'LGA': d.organization_lga || '',
    'Phone': d.phone || '',
    'Next Verification Date': d.next_verification_due || 'Never',
    'Last Verified': d.last_verification_date || 'Never',
    'Verifications Done': d.verification_count || 0,
    'Days Overdue': d.days_overdue || 0,
    'Status': formatStatusLabel(d.status),
  }));
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(data);
  XLSX.utils.book_append_sheet(wb, ws, 'Asset Verification');
  await saveWorkbook(wb, `Asset_Verification_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

async function printAssetVerification() {
  if (dueForVerification.value.length === 0) {
    toast.warning('No records to print');
    return;
  }
  const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
  const officeName = settingsStore.officeName || 'Code of Conduct Bureau, State Office';

  let html = `
    <div class="print-header">
      <h1>CODE OF CONDUCT BUREAU</h1>
      <p>${officeName}</p>
      <p><strong>Asset Verification List</strong> — ${today}</p>
    </div>
    <table>
      <thead>
        <tr>
          <th>S/N</th>
          <th>Reference No.</th>
          <th>Full Name</th>
          <th>Organization</th>
          <th>Last Verified</th>
          <th>Next Verification</th>
          <th>Days Overdue</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        ${dueForVerification.value
          .map(
            (d, i) => `
          <tr>
            <td>${i + 1}</td>
            <td>${d.latest_reference_no || '—'}</td>
            <td>${d.full_name}</td>
            <td>${d.organization_name}</td>
            <td>${d.last_verification_date ? formatDate(d.last_verification_date) : 'Never'}</td>
            <td>${d.next_verification_due ? formatDate(d.next_verification_due) : 'Never'}</td>
            <td style="${d.is_overdue ? 'color:#dc2626;font-weight:700;' : ''}">${d.days_overdue || 0}</td>
            <td>${formatStatusLabel(d.status)}</td>
          </tr>`
          )
          .join('')}
      </tbody>
    </table>
    <div class="print-footer">
      <span>${officeName} · Total for Asset Verification: ${dueForVerification.value.length}</span>
      <span>Generated: ${today} by ${authStore.user?.full_name || 'System'}</span>
    </div>
  `;

  await printHtml({ html, orientation: 'landscape' });
}

function formatDate(dateStr) {
  if (!dateStr) return '—';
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
    case 'queried': return 'bg-status-queried-bg text-status-queried-text';
    case 'cleared': return 'bg-status-cleared-bg text-status-cleared-text';
    default: return 'bg-gray-100 text-gray-600';
  }
}

onMounted(async () => {
  await loadData();
  if (route.query.declarant && canManage.value) {
    const targetId = String(route.query.declarant);
    try {
      const target = await db.selectOne(
        `SELECT d.*, o.name as organization_name
         FROM declarants d
         JOIN organizations o ON o.id = d.organization_id
         WHERE d.id = ? AND d.deleted_at IS NULL`,
        [targetId]
      );
      if (target) openVerifyModal(target);
    } catch (err) {
      console.error('Failed to load declarant for asset verification:', err);
    } finally {
      router.replace({ name: 'AssetVerification', query: {} });
    }
  }
});
</script>

<template>
  <div class="p-6 space-y-6">
    <!-- Header -->
    <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold text-text-primary">Asset Verification</h1>
        <p class="text-text-secondary mt-1">Officers verify assets declared by public officers</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button @click="exportAssetVerification" class="btn-secondary flex items-center gap-2">
          <Download class="w-4 h-4" />
          Export Excel
        </button>
        <button @click="printAssetVerification" class="btn-secondary flex items-center gap-2">
          <Printer class="w-4 h-4" />
          Print List
        </button>
      </div>
    </div>

    <!-- Summary Stats -->
    <div class="grid grid-cols-1 sm:grid-cols-4 gap-4">
      <div class="card p-4">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Due for Asset Verification</p>
            <p class="text-3xl font-bold text-text-primary mt-1">{{ dueForVerification.length }}</p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-blue-100 flex items-center justify-center">
            <UserCheck class="w-6 h-6 text-blue-600" />
          </div>
        </div>
      </div>
      <div class="card p-4">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Overdue</p>
            <p class="text-3xl font-bold text-red-600 mt-1">{{ dueForVerification.filter((d) => d.is_overdue).length }}</p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-red-100 flex items-center justify-center">
            <AlertTriangle class="w-6 h-6 text-red-600" />
          </div>
        </div>
      </div>
      <div class="card p-4">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Never Verified</p>
            <p class="text-3xl font-bold text-amber-600 mt-1">
              {{ dueForVerification.filter((d) => !d.last_verification_date && !d.next_verification_due).length }}
            </p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-amber-100 flex items-center justify-center">
            <Clock class="w-6 h-6 text-amber-600" />
          </div>
        </div>
      </div>
      <div class="card p-4">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Affected MDAs</p>
            <p class="text-3xl font-bold text-text-primary mt-1">{{ new Set(dueForVerification.map((d) => d.organization_id)).size }}</p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-green-100 flex items-center justify-center">
            <Building2 class="w-6 h-6 text-green-600" />
          </div>
        </div>
      </div>
    </div>

    <!-- Filters -->
    <div class="card p-4">
      <div class="flex flex-wrap gap-3">
        <div class="relative flex-1 min-w-[220px]">
          <Search class="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-text-secondary" />
          <input
            v-model="searchQuery"
            @keyup.enter="loadData"
            type="text"
            placeholder="Ref no, name, staff ID, MDA..."
            class="input-field pl-10"
          />
        </div>
        <select v-model="orgFilter" @change="loadData" class="input-field w-52">
          <option value="">All Organizations</option>
          <option v-for="o in organizations" :key="o.id" :value="o.id">{{ o.name }}</option>
        </select>
        <select v-model="cycleFilter" @change="loadData" class="input-field w-32">
          <option value="">All Years</option>
          <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
        </select>
        <select v-model="categoryFilter" @change="loadData" class="input-field w-36">
          <option value="">All Categories</option>
          <option value="LGPO">LGPO</option>
          <option value="SPO">SPO</option>
          <option value="FPO">FPO</option>
        </select>
        <select v-model="lgaFilter" @change="loadData" class="input-field w-40">
          <option value="">All LGAs</option>
          <option v-for="lga in availableLgas" :key="lga" :value="lga">{{ lga }}</option>
        </select>
        <select v-model="statusFilter" @change="loadData" class="input-field w-36">
          <option value="">All Status</option>
          <option value="submitted">Submitted</option>
          <option value="verified">Verified</option>
        </select>
      </div>
    </div>

    <!-- Table -->
    <div class="card">
      <DataTable
        table-key="asset_verification"
        :locked-keys="['full_name', 'actions']"
        :columns="columns"
        :data="dueForVerification"
        :loading="isLoading"
        :empty-message="'No declarants currently due for asset verification'"
        :empty-icon="UserCheck"
        :row-key="'id'"
        :hoverable="true"
        :striped="true"
      >
        <template #latest_reference_no="{ row }">
          <span class="font-mono text-xs text-primary font-medium">{{ row.latest_reference_no || '—' }}</span>
        </template>
        <template #full_name="{ row }">
          <div>
            <p class="font-medium text-text-primary leading-tight">{{ row.full_name }}</p>
            <p class="text-xs text-text-secondary mt-0.5">
              {{ row.staff_id || 'No Staff ID' }}<span v-if="row.rank"> · {{ row.rank }}</span>
            </p>
          </div>
        </template>
        <template #organization_name="{ row }">
          <span class="block max-w-[220px] truncate" :title="row.organization_name">{{ row.organization_name }}</span>
        </template>
        <template #next_verification_due="{ row }">
          <span class="font-medium whitespace-nowrap" :class="row.is_overdue ? 'text-red-600' : 'text-text-secondary'">
            {{ formatDate(row.next_verification_due) }}
          </span>
        </template>
        <template #last_verification_date="{ row }">
          <span class="whitespace-nowrap">
            {{ row.last_verification_date ? formatDate(row.last_verification_date) : 'Never' }}
            <span v-if="row.verification_count > 0" class="text-xs text-text-secondary">({{ row.verification_count }}×)</span>
          </span>
        </template>
        <template #days_overdue="{ row }">
          <span v-if="row.days_overdue > 0" class="text-red-600 font-semibold whitespace-nowrap">{{ row.days_overdue }}d</span>
          <span v-else class="text-text-secondary">—</span>
        </template>
        <template #status="{ row }">
          <span :class="['status-pill', getStatusClass(row.status)]">{{ formatStatusLabel(row.status) }}</span>
        </template>
        <template #actions="{ row }">
          <div class="flex items-center gap-1">
            <button
              v-if="canManage"
              @click="openVerifyModal(row)"
              class="btn-ghost p-1.5 text-text-secondary hover:text-green-600"
              title="Record Verification"
            >
              <UserCheck class="w-4 h-4" />
            </button>
            <button
              v-if="canManage"
              @click="scheduleVisitForOrg(row)"
              class="btn-ghost p-1.5 text-text-secondary hover:text-blue-600"
              title="Schedule Verification Visit"
            >
              <CalendarPlus class="w-4 h-4" />
            </button>
            <button
              @click="viewDeclarant(row.id)"
              class="btn-ghost p-1.5 text-text-secondary hover:text-primary"
              title="View Declarant"
            >
              <Eye class="w-4 h-4" />
            </button>
          </div>
        </template>
      </DataTable>
    </div>

    <!-- Record Asset Verification Modal -->
    <Modal v-model="showVerifyModal" title="Record Asset Verification" size="md">
      <div v-if="verifyingDeclarant" class="space-y-4">
        <div class="bg-gray-50 p-4 rounded-lg">
          <p class="font-medium text-text-primary">{{ verifyingDeclarant.full_name }}</p>
          <p class="text-sm text-text-secondary">{{ verifyingDeclarant.organization_name }}</p>
          <p class="text-sm text-text-secondary">
            Last Verified: {{ formatDate(verifyingDeclarant.last_verification_date) || 'Never' }}
          </p>
        </div>

        <div>
          <label class="label-field">Verification Result *</label>
          <select v-model="verifyForm.result" class="input-field" required>
            <option value="verified">Verified</option>
            <option value="queried">Queried</option>
            <option value="cleared">Cleared</option>
          </select>
        </div>

        <div>
          <label class="label-field">Findings / Notes</label>
          <textarea v-model="verifyForm.notes" rows="3" class="input-field" placeholder="Asset verification findings, physical inspection remarks..." />
        </div>

        <p class="text-xs text-text-secondary">
          Next verification cycle: {{ formatDate(db.addYears(db.todayISO(), 4)) }}
        </p>
      </div>

      <template #footer>
        <button type="button" @click="showVerifyModal = false" :disabled="isVerifying" class="btn-secondary">Cancel</button>
        <button type="button" @click="handleVerify" class="btn-primary" :disabled="!verifyingDeclarant || isVerifying">
          <UserCheck class="w-4 h-4 mr-1" />
          {{ isVerifying ? 'Saving...' : 'Save Verification' }}
        </button>
      </template>
    </Modal>
  </div>
</template>
