<script setup>
import { ref, onMounted, computed } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { db } from '@/services/db';
import * as XLSX from 'xlsx';
import DataTable from '@/components/DataTable.vue';
import { toast } from '@/composables/useToast';
import {
  Users,
  AlertTriangle,
  Search,
  Filter,
  Download,
  FileSpreadsheet,
  Eye,
  Building2,
  ChevronDown,
  Calendar,
  MapPin,
  Layers,
  Clock,
} from 'lucide-vue-next';

const router = useRouter();
const authStore = useAuthStore();
const canManage = computed(() => authStore.isAdmin || authStore.isDirector || authStore.isRegistry);

const isLoading = ref(false);
const searchQuery = ref('');
const orgFilter = ref('');
const cycleFilter = ref('');
const categoryFilter = ref('');
const lgaFilter = ref('');
const organizations = ref([]);
const defaulters = ref([]);
const years = ref([]);
const availableLgas = ref([]);

const columns = [
  { key: 'full_name', label: 'Full Name', sortable: true },
  { key: 'staff_id', label: 'Staff ID', sortable: true },
  { key: 'rank_gl', label: 'Rank / GL', sortable: false },
  { key: 'organization_name', label: 'Organization', sortable: true },
  { key: 'phone', label: 'Phone', sortable: false },
  { key: 'date_due_for_declaration', label: 'Due Date', sortable: true },
  { key: 'days_overdue', label: 'Days Overdue', sortable: true },
  { key: 'last_declaration_date', label: 'Last Declaration', sortable: true },
  { key: 'declaration_cycle_year', label: 'Cycle Year', sortable: true },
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

    // Load defaulters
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
        AND d.date_due_for_declaration IS NOT NULL
        AND d.date_due_for_declaration != ''
        AND d.date_due_for_declaration <= date('now')
        AND (
          d.status = 'not_submitted'
          OR NOT EXISTS (
            SELECT 1 FROM declarations dec2
            WHERE dec2.declarant_id = d.id
              AND dec2.next_due_date IS NOT NULL
              AND dec2.next_due_date > date('now')
          )
        )
    `;
    const params = [];

    if (searchQuery.value) {
      sql += ` AND (d.full_name LIKE ? OR d.staff_id LIKE ? OR d.phone LIKE ?)`;
      params.push(`%${searchQuery.value}%`, `%${searchQuery.value}%`, `%${searchQuery.value}%`);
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

    sql += ` ORDER BY o.name, d.full_name`;

    const rows = await db.select(sql, params);

    // Compute days overdue for each defaulter
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    defaulters.value = rows.map(d => ({
      ...d,
      days_overdue: d.date_due_for_declaration
        ? Math.max(0, Math.floor((today - new Date(d.date_due_for_declaration + 'T00:00:00')) / (1000 * 60 * 60 * 24)))
        : 0,
    }));
  } catch (error) {
    console.error('Failed to load defaulters:', error);
  } finally {
    isLoading.value = false;
  }
}

function viewDeclarant(declarantId) {
  router.push(`/declarants/${declarantId}`);
}

function exportDefaulters() {
  if (defaulters.value.length === 0) {
    toast.warning('No defaulters to export');
    return;
  }

  // Group by MDA for the export
  const grouped = {};
  for (const d of defaulters.value) {
    if (!grouped[d.organization_name]) {
      grouped[d.organization_name] = [];
    }
    grouped[d.organization_name].push(d);
  }

  const wb = XLSX.utils.book_new();

  for (const [mda, decls] of Object.entries(grouped)) {
    const data = decls.map(d => ({
      'Full Name': d.full_name,
      'Staff ID': d.staff_id || '',
      'Rank': d.rank || '',
      'Grade Level': d.grade_level || '',
      'Department': d.department || '',
      'Phone': d.phone || '',
      'Email': d.email || '',
      'Due Date': d.date_due_for_declaration || '',
      'Cycle Year': d.declaration_cycle_year || '',
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    // Truncate sheet name to 31 chars (Excel limit)
    const sheetName = mda.substring(0, 31);
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
  }

  // Summary sheet
  const summaryData = Object.entries(grouped).map(([mda, decls]) => ({
    'MDA': mda,
    'Defaulters Count': decls.length,
  }));
  const summaryWs = XLSX.utils.json_to_sheet(summaryData);
  XLSX.utils.book_append_sheet(wb, summaryWs, 'Summary');

  XLSX.writeFile(wb, `Defaulters_List_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

function printDefaultersList() {
  if (defaulters.value.length === 0) {
    toast.warning('No defaulters to print');
    return;
  }

  // Group by MDA
  const grouped = {};
  for (const d of defaulters.value) {
    if (!grouped[d.organization_name]) {
      grouped[d.organization_name] = [];
    }
    grouped[d.organization_name].push(d);
  }

  // Create print window
  const printWindow = window.open('', '_blank', 'width=1200,height=800');
  if (!printWindow) {
    toast.error('Please allow popups to print');
    return;
  }

  let html = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Defaulters List - CCB State Office</title>
      <style>
        body { font-family: Arial, sans-serif; margin: 20mm; font-size: 11px; }
        @page { size: A4 landscape; margin: 15mm; }
        .header { text-align: center; margin-bottom: 20px; border-bottom: 2px solid #14532D; padding-bottom: 10px; }
        .header h1 { margin: 0; font-size: 18px; color: #14532D; }
        .header p { margin: 2px 0; font-size: 12px; color: #666; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 30px; page-break-inside: auto; }
        th, td { border: 1px solid #ddd; padding: 4px 6px; text-align: left; font-size: 10px; }
        th { background: #14532D; color: white; font-weight: bold; }
        tr:nth-child(even) { background: #f9f9f9; }
        .mda-header { background: #e8f5e9; font-weight: bold; }
        .mda-header td { padding: 8px 6px; font-size: 11px; }
        .footer { margin-top: 30px; text-align: center; font-size: 10px; color: #666; }
        @media print { .no-print { display: none; } }
      </style>
    </head>
    <body>
      <div class="header">
        <h1>CODE OF CONDUCT BUREAU</h1>
        <p>State Office</p>
        <p>Defaulters List (Not Submitted) - ${new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' })}</p>
      </div>
  `;

  for (const [mda, decls] of Object.entries(grouped)) {
    html += `
      <table>
        <thead>
          <tr class="mda-header">
            <td colspan="10">${mda} (${decls.length} defaulters)</td>
          </tr>
          <tr>
            <th>S/N</th>
            <th>Full Name</th>
            <th>Staff ID</th>
            <th>Rank / GL</th>
            <th>Department</th>
            <th>Phone</th>
            <th>Due Date</th>
            <th>Cycle Year</th>
            <th>Days Overdue</th>
            <th>Last Declaration</th>
          </tr>
        </thead>
        <tbody>
    `;

    decls.forEach((d, i) => {
      html += `
        <tr>
          <td>${i + 1}</td>
          <td>${d.full_name}</td>
          <td>${d.staff_id || '—'}</td>
          <td>${d.rank || '—'} / ${d.grade_level || '—'}</td>
          <td>${d.department || '—'}</td>
          <td>${d.phone || '—'}</td>
          <td>${d.date_due_for_declaration ? new Date(d.date_due_for_declaration + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}</td>
          <td>${d.declaration_cycle_year || '—'}</td>
          <td>${d.days_overdue || 0}</td>
          <td>${d.last_declaration_date ? new Date(d.last_declaration_date + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}</td>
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
        <p>Total Defaulters: ${defaulters.value.length} across ${Object.keys(grouped).length} MDAs</p>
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

onMounted(() => {
  loadData();
});
</script>

<template>
  <div class="p-6 space-y-6">
    <!-- Header -->
    <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold text-text-primary">Defaulters</h1>
        <p class="text-text-secondary mt-1">Public officers who have not submitted their asset declaration</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button @click="exportDefaulters" class="btn-secondary flex items-center gap-2">
          <Download class="w-4 h-4" />
          Export to Excel
        </button>
        <button @click="printDefaultersList" class="btn-secondary flex items-center gap-2">
          <FileSpreadsheet class="w-4 h-4" />
          Print List (A4 Landscape)
        </button>
      </div>
    </div>

    <!-- Filters -->
    <div class="card p-4">
      <div class="flex flex-col sm:flex-row gap-4">
        <div class="relative flex-1 min-w-[200px]">
          <Search class="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-text-secondary" />
          <input
            v-model="searchQuery"
            @keyup.enter="loadData"
            type="text"
            placeholder="Name, staff ID..."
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
      </div>
    </div>

    <!-- Summary Stats -->
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
      <div class="card p-4">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Total Defaulters</p>
            <p class="text-3xl font-bold text-red-600 mt-1">{{ defaulters.length }}</p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-red-100 flex items-center justify-center">
            <AlertTriangle class="w-6 h-6 text-red-600" />
          </div>
        </div>
      </div>
      <div class="card p-4">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Affected MDAs</p>
            <p class="text-3xl font-bold text-text-primary mt-1">
              {{ new Set(defaulters.map(d => d.organization_id)).size }}
            </p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-blue-100 flex items-center justify-center">
            <Building2 class="w-6 h-6 text-blue-600" />
          </div>
        </div>
      </div>
      <div class="card p-4">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Current Cycle</p>
            <p class="text-3xl font-bold text-text-primary mt-1">{{ new Date().getFullYear() }}</p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-amber-100 flex items-center justify-center">
            <FileSpreadsheet class="w-6 h-6 text-amber-600" />
          </div>
        </div>
      </div>
    </div>

    <!-- Table -->
    <div class="card">
      <DataTable
        :columns="columns"
        :data="defaulters"
        :loading="isLoading"
        :empty-message="'No defaulters found'"
        :empty-icon="Users"
        :row-key="'id'"
        :hoverable="true"
        :striped="true"
      >
        <template #rank_gl="{ row }">
          <span>{{ row.rank || '—' }} / {{ row.grade_level || '—' }}</span>
        </template>
        <template #organization_name="{ row }">
          <span class="hidden sm:inline">{{ row.organization_name }}</span>
        </template>
        <template #phone="{ row }">
          <span>{{ row.phone || '—' }}</span>
        </template>
        <template #date_due_for_declaration="{ row }">
          <span>{{ formatDate(row.date_due_for_declaration) }}</span>
        </template>
        <template #days_overdue="{ row }">
          <span class="font-medium text-red-600">{{ row.days_overdue || 0 }}</span>
        </template>
        <template #last_declaration_date="{ row }">
          <span>{{ formatDate(row.last_declaration_date) }}</span>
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
          </div>
        </template>
      </DataTable>
    </div>
  </div>
</template>