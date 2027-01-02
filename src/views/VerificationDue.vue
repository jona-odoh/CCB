<script setup>
import { ref, onMounted, computed } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { useLicenseStore } from '@/stores/license';
import { db } from '@/services/db';
import { toast } from '@/composables/useToast';
import { formatStatusLabel } from '@/utils/labels';
import * as XLSX from 'xlsx';
import DataTable from '@/components/DataTable.vue';
import Modal from '@/components/Modal.vue';
import {
  CheckCircle2,
  AlertTriangle,
  Search,
  Filter,
  Download,
  FileSpreadsheet,
  Eye,
  Edit,
  ChevronDown,
  Calendar,
  Clock,
  Layers,
  MapPin,
  UserCheck,
} from 'lucide-vue-next';

const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();
const licenseStore = useLicenseStore();
const canManage = computed(() => (authStore.isAdmin || authStore.isDirector || authStore.isVerification) && !licenseStore.isReadOnly);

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
const verifyForm = ref({
  result: 'verified',
  notes: '',
});

const columns = [
  { key: 'full_name', label: 'Declarant', sortable: true },
  { key: 'organization_name', label: 'Organization', sortable: true },
  { key: 'next_verification_due', label: 'Next Due', sortable: true },
  { key: 'last_verification_date', label: 'Last Verified', sortable: true },
  { key: 'days_overdue', label: 'Overdue', sortable: true },
  { key: 'status', label: 'Status', sortable: true },
  { key: 'actions', label: 'Actions', sortable: false },
];

async function loadData() {
  isLoading.value = true;
  try {
    // Load organizations
    const orgs = await db.select(
      `SELECT id, name FROM organizations WHERE deleted_at IS NULL ORDER BY name`
    );
    organizations.value = orgs;

    // Load years
    const yearRows = await db.select(
      `SELECT DISTINCT declaration_cycle_year FROM declarants WHERE deleted_at IS NULL AND declaration_cycle_year IS NOT NULL ORDER BY declaration_cycle_year DESC`
    );
    years.value = yearRows.map(r => r.declaration_cycle_year).filter(Boolean);

    // Load available LGAs from organizations
    const lgaRows = await db.select(
      `SELECT DISTINCT lga FROM organizations WHERE deleted_at IS NULL AND lga IS NOT NULL AND lga != '' ORDER BY lga`
    );
    availableLgas.value = lgaRows.map(r => r.lga);

    // Load declarants due for verification
    // Criteria: 4-year cycle based on declaration_cycle_year
    // A declarant is due for verification if:
    // - status is 'submitted' or 'verified'
    // - next_verification_due is past due OR null (never verified)
    // - OR 4 years have passed since last_verification_date
    let sql = `
      SELECT
        d.*,
        o.name as organization_name,
        o.category as organization_category,
        o.lga as organization_lga,
        (
          SELECT MAX(date_submitted)
          FROM declarations decl
          WHERE decl.declarant_id = d.id
        ) as last_declaration_date
      FROM declarants d
      JOIN organizations o ON o.id = d.organization_id
      WHERE d.deleted_at IS NULL AND o.deleted_at IS NULL
        AND d.status IN ('submitted', 'verified')
    `;
    const params = [];

    // Handle declarant ID filter from route query
    if (route.query.declarant) {
      sql += ` AND d.id = ?`;
      params.push(route.query.declarant);
    } else {
      if (searchQuery.value) {
        sql += ` AND (d.full_name LIKE ? OR d.staff_id LIKE ? OR d.phone LIKE ? OR o.name LIKE ?)`;
        params.push(`%${searchQuery.value}%`, `%${searchQuery.value}%`, `%${searchQuery.value}%`, `%${searchQuery.value}%`);
      }
      if (orgFilter.value) {
        sql += ` AND d.organization_id = ?`;
        params.push(orgFilter.value);
      }
      if (cycleFilter.value) {
        sql += ` AND d.declaration_cycle_year = ?`;
        params.push(cycleFilter.value);
      }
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

    // Compute days overdue for verification
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    dueForVerification.value = rows.map(d => {
      let daysOverdue = 0;
      let isOverdue = false;
      
      // Check next_verification_due first
      if (d.next_verification_due) {
        const dueDate = new Date(d.next_verification_due + 'T00:00:00');
        daysOverdue = Math.floor((today - dueDate) / (1000 * 60 * 60 * 24));
        isOverdue = daysOverdue > 0;
      } else if (d.last_verification_date) {
        // If no next_due but has last_verification, check 4 years from last
        const lastVerified = new Date(d.last_verification_date + 'T00:00:00');
        const nextDue = new Date(lastVerified);
        nextDue.setFullYear(lastVerified.getFullYear() + 4);
        daysOverdue = Math.floor((today - nextDue) / (1000 * 60 * 60 * 24));
        isOverdue = daysOverdue > 0;
      } else {
        // Never verified - check 4 years from declaration_cycle_year
        const cycleStart = new Date(`${d.declaration_cycle_year}-01-01`);
        const nextDue = new Date(cycleStart);
        nextDue.setFullYear(cycleStart.getFullYear() + 4);
        daysOverdue = Math.floor((today - nextDue) / (1000 * 60 * 60 * 24));
        isOverdue = daysOverdue > 0;
      }

      return {
        ...d,
        days_overdue: Math.max(0, daysOverdue),
        is_overdue: isOverdue,
      };
    });
  } catch (error) {
    console.error('Failed to load verification due:', error);
  } finally {
    isLoading.value = false;
  }
}

function viewDeclarant(declarantId) {
  router.push(`/declarants/${declarantId}`);
}

function openVerifyModal(declarant) {
  verifyingDeclarant.value = declarant;
  verifyForm.value = {
    result: 'verified',
    notes: '',
  };
  showVerifyModal.value = true;
}

async function handleVerify() {
  if (!verifyingDeclarant.value) return;

  const now = db.nowISO();
  const today = db.todayISO();
  const nextDue = db.addYears(today, 4);

  try {
    await db.transaction([
      // Insert verification record
      {
        sql: `INSERT INTO verifications (
          id, declarant_id, verified_date, verified_by_user_id, verified_by_name,
          result, notes, next_due_date, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          globalThis.crypto.randomUUID(),
          verifyingDeclarant.value.id,
          today,
          authStore.userId,
          authStore.user?.full_name || 'System',
          verifyForm.value.result,
          verifyForm.value.notes,
          nextDue,
          now,
          now,
        ],
      },
      // Update declarant
      {
        sql: `UPDATE declarants SET
          last_verification_date = ?,
          next_verification_due = ?,
          verification_count = verification_count + 1,
          status = ?,
          updated_at = ?
        WHERE id = ?`,
        params: [
          today,
          nextDue,
          verifyForm.value.result === 'verified' ? 'verified' : verifyForm.value.result,
          now,
          verifyingDeclarant.value.id,
        ],
      },
      // Audit log
      {
        sql: `INSERT INTO audit_logs (id, user_id, user_name, action, entity, entity_id, details, created_at)
          VALUES (?, ?, ?, 'verify', 'declarant', ?, ?, ?)`,
        params: [
          globalThis.crypto.randomUUID(),
          authStore.userId,
          authStore.user?.full_name || 'System',
          verifyingDeclarant.value.id,
          JSON.stringify({ result: verifyForm.value.result, notes: verifyForm.value.notes }),
          now,
        ],
      },
    ]);

    showVerifyModal.value = false;
    verifyingDeclarant.value = null;
    await loadData();
  } catch (error) {
    console.error('Failed to verify declarant:', error);
    toast.error('Failed to verify declarant: ' + String(error?.message || error));
  }
}

function exportVerificationDue() {
  if (dueForVerification.value.length === 0) {
    toast.warning('No records to export');
    return;
  }

  const data = dueForVerification.value.map(d => ({
    'Full Name': d.full_name,
    'Staff ID': d.staff_id || '',
    'Rank': d.rank || '',
    'Grade Level': d.grade_level || '',
    'Department': d.department || '',
    'Organization': d.organization_name,
    'Category': d.organization_category || '',
    'LGA': d.organization_lga || '',
    'Phone': d.phone || '',
    'Email': d.email || '',
    'Declaration Due Date': d.date_due_for_declaration || '',
    'Cycle Year': d.declaration_cycle_year || '',
    'Next Verification Due': d.next_verification_due || 'Never',
    'Last Verified': d.last_verification_date || 'Never',
    'Verifications Done': d.verification_count || 0,
    'Days Overdue': d.days_overdue || 0,
    'Status': d.status,
    'Overdue': d.is_overdue ? 'Yes' : 'No',
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(data);
  XLSX.utils.book_append_sheet(wb, ws, 'Verification Due');
  XLSX.writeFile(wb, `Verification_Due_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

function printVerificationDue() {
  if (dueForVerification.value.length === 0) {
    toast.warning('No records to print');
    return;
  }

  const printWindow = window.open('', '_blank', 'width=1200,height=800');
  if (!printWindow) {
    toast.error('Please allow popups to print');
    return;
  }

  const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
  
  let html = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Verification Due List - CCB State Office</title>
      <style>
        body { font-family: Arial, sans-serif; margin: 20mm; font-size: 10px; }
        @page { size: A4 landscape; margin: 15mm; }
        .header { text-align: center; margin-bottom: 20px; border-bottom: 2px solid #14532D; padding-bottom: 10px; }
        .header h1 { margin: 0; font-size: 16px; color: #14532D; }
        .header p { margin: 2px 0; font-size: 10px; color: #666; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 30px; page-break-inside: auto; }
        th, td { border: 1px solid #ddd; padding: 3px 4px; text-align: left; font-size: 9px; }
        th { background: #14532D; color: white; font-weight: bold; }
        tr:nth-child(even) { background: #f9f9f9; }
        .mda-header { background: #e8f5e9; font-weight: bold; }
        .mda-header td { padding: 6px 4px; font-size: 10px; }
        .overdue { background: #fee2e2; color: #dc2626; font-weight: bold; }
        .footer { margin-top: 30px; text-align: center; font-size: 9px; color: #666; }
        @media print { .no-print { display: none; } }
      </style>
    </head>
    <body>
      <div class="header">
        <h1>CODE OF CONDUCT BUREAU</h1>
        <p>State Office</p>
        <p>Verification Due List (4-Year Cycle) - ${today}</p>
      </div>
  `;

  // Group by MDA
  const grouped = {};
  for (const d of dueForVerification.value) {
    if (!grouped[d.organization_name]) {
      grouped[d.organization_name] = [];
    }
    grouped[d.organization_name].push(d);
  }

  for (const [mda, decls] of Object.entries(grouped)) {
    html += `
      <table>
        <thead>
          <tr class="mda-header">
            <td colspan="12">${mda} (${decls.length} officers)</td>
          </tr>
          <tr>
            <th>S/N</th>
            <th>Full Name</th>
            <th>Staff ID</th>
            <th>Rank / GL</th>
            <th>Department</th>
            <th>Phone</th>
            <th>Decl. Due</th>
            <th>Next Verif. Due</th>
            <th>Last Verified</th>
            <th>Verif. Count</th>
            <th>Days Overdue</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
    `;

    decls.forEach((d, i) => {
      const overdueClass = d.is_overdue ? 'overdue' : '';
      html += `
        <tr>
          <td>${i + 1}</td>
          <td>${d.full_name}</td>
          <td>${d.staff_id || '—'}</td>
          <td>${d.rank || '—'} / ${d.grade_level || '—'}</td>
          <td>${d.department || '—'}</td>
          <td>${d.phone || '—'}</td>
          <td>${d.date_due_for_declaration ? new Date(d.date_due_for_declaration + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}</td>
          <td>${d.next_verification_due ? new Date(d.next_verification_due + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Never'}</td>
          <td>${d.last_verification_date ? new Date(d.last_verification_date + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Never'}</td>
          <td>${d.verification_count || 0}</td>
          <td class="${overdueClass}">${d.days_overdue || 0}</td>
          <td>${d.status}</td>
        </tr>
      `;
    });

    html += `
        </tbody>
      </table>
    `;
  }

  html += `
      <div class="footer">
        <p>Total Due for Verification: ${dueForVerification.value.length} across ${Object.keys(grouped).length} MDAs</p>
        <p>Overdue: ${dueForVerification.value.filter(d => d.is_overdue).length}</p>
        <p>Generated by CCB State Office Management System v1.0.0</p>
      </div>
    </body>
    </html>
  `;

  printWindow.document.write(html);
  printWindow.document.close();
  printWindow.focus();
  printWindow.print();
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
    case 'overdue': return 'bg-status-overdue-bg text-status-overdue-text';
    case 'queried': return 'bg-status-queried-bg text-status-queried-text';
    case 'cleared': return 'bg-status-cleared-bg text-status-cleared-text';
    default: return 'bg-gray-100 text-gray-600';
  }
}

function getOverdueClass(row) {
  return row.is_overdue ? 'text-red-600 font-bold' : 'text-text-secondary';
}

onMounted(async () => {
  // Check for pre-filter from declarant view
  if (route.query.declarant) {
    searchQuery.value = route.query.declarant;
  }
  await loadData();
});
</script>

<template>
  <div class="p-6 space-y-6">
    <!-- Header -->
    <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold text-text-primary">Verification Due (4-Year Cycle)</h1>
        <p class="text-text-secondary mt-1">Public officers due for 4-year asset declaration verification</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button @click="exportVerificationDue" class="btn-secondary flex items-center gap-2">
          <Download class="w-4 h-4" />
          Export to Excel
        </button>
        <button @click="printVerificationDue" class="btn-secondary flex items-center gap-2">
          <FileSpreadsheet class="w-4 h-4" />
          Print List (A4 Landscape)
        </button>
      </div>
    </div>

    <!-- Summary Stats -->
    <div class="grid grid-cols-1 sm:grid-cols-4 gap-4">
      <div class="card p-4">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Total Due</p>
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
            <p class="text-3xl font-bold text-red-600 mt-1">
              {{ dueForVerification.filter(d => d.is_overdue).length }}
            </p>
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
              {{ dueForVerification.filter(d => !d.last_verification_date && !d.next_verification_due).length }}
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
            <p class="text-3xl font-bold text-text-primary mt-1">
              {{ new Set(dueForVerification.map(d => d.organization_id)).size }}
            </p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-green-100 flex items-center justify-center">
            <Building2 class="w-6 h-6 text-green-600" />
          </div>
        </div>
      </div>
    </div>

    <!-- Filters -->
    <div class="card p-4">
      <div class="flex flex-col sm:flex-row gap-4">
        <div class="relative flex-1 min-w-[220px]">
          <Search class="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-text-secondary" />
          <input
            v-model="searchQuery"
            @keyup.enter="loadData"
            type="text"
            placeholder="Name, staff ID, MDA..."
            class="input-field pl-10"
          />
        </div>
        <select v-model="orgFilter" @change="loadData" class="input-field w-56">
          <option value="">All Organizations</option>
          <option v-for="o in organizations" :key="o.id" :value="o.id">{{ o.name }}</option>
        </select>
        <select v-model="cycleFilter" @change="loadData" class="input-field w-36">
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
        <select v-model="statusFilter" @change="loadData" class="input-field w-40">
          <option value="">All Status</option>
          <option value="submitted">Submitted</option>
          <option value="verified">Verified</option>
        </select>
      </div>
    </div>

    <!-- Table -->
    <div class="card">
      <DataTable
        :columns="columns"
        :data="dueForVerification"
        :loading="isLoading"
        :empty-message="'No officers due for verification'"
        :empty-icon="UserCheck"
        :row-key="'id'"
        :hoverable="true"
        :striped="true"
      >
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
              @click="viewDeclarant(row.id)"
              class="btn-ghost p-1.5 text-text-secondary hover:text-primary"
              title="View Declarant"
            >
              <Eye class="w-4 h-4" />
            </button>
            <button
              v-if="canManage"
              @click="openVerifyModal(row)"
              class="btn-ghost p-1.5 text-text-secondary hover:text-green-600"
              title="Verify"
            >
              <UserCheck class="w-4 h-4" />
            </button>
          </div>
        </template>
      </DataTable>
    </div>

    <!-- Verify Modal -->
    <Modal v-model="showVerifyModal" title="Record Verification" size="md">
      <div v-if="verifyingDeclarant" class="space-y-4">
        <div class="bg-gray-50 p-4 rounded-lg">
          <p class="font-medium text-text-primary">{{ verifyingDeclarant.full_name }}</p>
          <p class="text-sm text-text-secondary">{{ verifyingDeclarant.organization_name }}</p>
          <p class="text-sm text-text-secondary">Cycle: {{ verifyingDeclarant.declaration_cycle_year }} | Status: {{ formatStatusLabel(verifyingDeclarant.status) }}</p>
          <p class="text-sm text-text-secondary">Last Verified: {{ formatDate(verifyingDeclarant.last_verification_date) || 'Never' }}</p>
          <p class="text-sm text-text-secondary">Next Due: {{ formatDate(verifyingDeclarant.next_verification_due) || 'Never' }}</p>
        </div>

        <div>
          <label class="label-field">Result *</label>
          <select v-model="verifyForm.result" class="input-field" required>
            <option value="verified">Verified</option>
            <option value="queried">Queried</option>
            <option value="cleared">Cleared</option>
          </select>
        </div>

        <div>
          <label class="label-field">Notes</label>
          <textarea v-model="verifyForm.notes" rows="3" class="input-field" placeholder="Verification notes, findings, etc." />
        </div>

        <p class="text-xs text-text-secondary">
          Verification date: {{ new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' }) }}<br />
          Next verification due: {{ formatDate(db.addYears(db.todayISO(), 4)) }}
        </p>
      </div>

      <template #footer>
        <button type="button" @click="showVerifyModal = false" class="btn-secondary">Cancel</button>
        <button type="button" @click="handleVerify" class="btn-primary" :disabled="!verifyingDeclarant">
          <UserCheck class="w-4 h-4 mr-1" />
          Record Verification
        </button>
      </template>
    </Modal>
  </div>
</template>

<script>
import { Building2 } from 'lucide-vue-next';
</script>