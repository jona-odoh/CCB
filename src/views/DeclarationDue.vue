<script setup>
import { ref, onMounted, computed } from 'vue';
import { useRouter } from 'vue-router';
import { invoke } from '@tauri-apps/api/core';
import { useAuthStore } from '@/stores/auth';
import { useSettingsStore } from '@/stores/settings';
import { useLicenseStore } from '@/stores/license';
import { db } from '@/services/db';
import { audit } from '@/services/audit';
import { toast } from '@/composables/useToast';
import { formatStatusLabel } from '@/utils/labels';
import { printHtml } from '@/services/print';
import { saveWorkbook } from '@/services/files';
import {
  getOfficeName,
  getIssuingAuthorityName,
  getSignatureImage,
  getPrintSignatureDefault,
  getSlipHeaderSettings,
} from '@/services/slip';
import * as XLSX from 'xlsx';
import DataTable from '@/components/DataTable.vue';
import Modal from '@/components/Modal.vue';
import SlipPreview from '@/components/SlipPreview.vue';
import {
  CalendarClock,
  AlertTriangle,
  Clock,
  Building2,
  Search,
  Download,
  Printer,
  Eye,
  FilePlus2,
  Plus,
} from 'lucide-vue-next';

const router = useRouter();
const authStore = useAuthStore();
const settingsStore = useSettingsStore();
const licenseStore = useLicenseStore();
const canReceive = computed(
  () => (authStore.isAdmin || authStore.isDirector || authStore.isRegistry) && !licenseStore.isReadOnly
);

const isLoading = ref(false);
const searchQuery = ref('');
const windowFilter = ref('all_90'); // all_90 | overdue | upcoming_30 | upcoming_90
const orgFilter = ref('');
const categoryFilter = ref('');
const lgaFilter = ref('');
const yearFilter = ref('');

const organizations = ref([]);
const availableLgas = ref([]);
const years = ref([]);
const dueList = ref([]);
const visibleTableColumns = ref([]);

// Receive Declaration Modal
const showReceiveModal = ref(false);
const receivingDeclarant = ref(null);
const isReceiving = ref(false);
const duplicateError = ref('');
const overrideDuplicate = ref(false);
const overrideReason = ref('');
const receiveForm = ref({
  declaration_type: 'periodic',
  form_serial_number: '',
  date_issued: '',
  date_submitted: new Date().toISOString().slice(0, 10),
  date_sworn_to_court: '',
  copies: 1,
  notes: '',
});
const showSlipPreview = ref(false);
const slipPreviewData = ref(null);

const columns = [
  { key: 'latest_reference_no', label: 'Reference No.', sortable: true },
  { key: 'full_name', label: 'Name', sortable: true },
  { key: 'rank', label: 'Rank', sortable: true },
  { key: 'organization_name', label: 'Organization', sortable: true },
  { key: 'organization_category', label: 'Category', sortable: true },
  { key: 'effective_lga', label: 'LGA', sortable: true },
  { key: 'last_submitted_date', label: 'Last Submitted', sortable: true },
  { key: 'effective_due_date', label: 'Next Due Date', sortable: true },
  { key: 'due_status_text', label: 'Due Status', sortable: true },
  { key: 'status', label: 'Status', sortable: true },
  { key: 'actions', label: 'Actions', sortable: false },
];

const defaultVisibleColumnKeys = [
  'latest_reference_no',
  'full_name',
  'organization_name',
  'last_submitted_date',
  'effective_due_date',
  'due_status_text',
  'status',
  'actions',
];

async function loadData() {
  isLoading.value = true;
  try {
    const [orgs, lgaRows, yearRows] = await Promise.all([
      db.select(`SELECT id, name FROM organizations WHERE deleted_at IS NULL ORDER BY name`),
      db.select(`SELECT DISTINCT lga FROM organizations WHERE deleted_at IS NULL AND lga IS NOT NULL AND lga != '' ORDER BY lga`),
      db.select(`SELECT DISTINCT declaration_cycle_year FROM declarants WHERE deleted_at IS NULL AND declaration_cycle_year IS NOT NULL ORDER BY declaration_cycle_year DESC`),
    ]);
    organizations.value = orgs;
    availableLgas.value = lgaRows.map((r) => r.lga);
    years.value = yearRows.map((r) => r.declaration_cycle_year).filter(Boolean);

    const dueExpr = `COALESCE(
      (SELECT dec.next_due_date
         FROM declarations dec
        WHERE dec.declarant_id = d.id AND COALESCE(dec.is_void, 0) = 0
        ORDER BY dec.date_submitted DESC, dec.created_at DESC
        LIMIT 1),
      d.date_due_for_declaration
    )`;

    let sql = `
      SELECT
        d.*,
        o.name as organization_name,
        o.category as organization_category,
        o.lga as organization_lga,
        COALESCE(NULLIF(d.lga, ''), o.lga, '') as effective_lga,
        (SELECT COALESCE(dec.reference_no, dec.slip_number)
           FROM declarations dec
          WHERE dec.declarant_id = d.id AND COALESCE(dec.is_void, 0) = 0
          ORDER BY dec.date_submitted DESC, dec.created_at DESC
          LIMIT 1) as latest_reference_no,
        (SELECT dec.date_submitted
           FROM declarations dec
          WHERE dec.declarant_id = d.id AND COALESCE(dec.is_void, 0) = 0
          ORDER BY dec.date_submitted DESC, dec.created_at DESC
          LIMIT 1) as last_submitted_date,
        (SELECT dec.declaration_type
           FROM declarations dec
          WHERE dec.declarant_id = d.id AND COALESCE(dec.is_void, 0) = 0
          ORDER BY dec.date_submitted DESC, dec.created_at DESC
          LIMIT 1) as last_declaration_type,
        ${dueExpr} as effective_due_date
      FROM declarants d
      JOIN organizations o ON o.id = d.organization_id
      WHERE d.deleted_at IS NULL
        AND o.deleted_at IS NULL
        AND ${dueExpr} IS NOT NULL
        AND ${dueExpr} != ''
        AND COALESCE((SELECT dec.declaration_type
                        FROM declarations dec
                       WHERE dec.declarant_id = d.id AND COALESCE(dec.is_void, 0) = 0
                       ORDER BY dec.date_submitted DESC, dec.created_at DESC
                       LIMIT 1), '') != 'exit'
    `;
    const params = [];

    if (windowFilter.value === 'overdue') {
      sql += ` AND ${dueExpr} <= date('now')`;
    } else if (windowFilter.value === 'upcoming_30') {
      sql += ` AND ${dueExpr} > date('now') AND ${dueExpr} <= date('now', '+30 days')`;
    } else if (windowFilter.value === 'upcoming_90') {
      sql += ` AND ${dueExpr} > date('now') AND ${dueExpr} <= date('now', '+90 days')`;
    } else {
      // all_90: Overdue + Upcoming within 90 days
      sql += ` AND ${dueExpr} <= date('now', '+90 days')`;
    }

    if (searchQuery.value) {
      sql += ` AND (d.full_name LIKE ? OR d.staff_id LIKE ? OR o.name LIKE ? OR EXISTS (SELECT 1 FROM declarations dec_s WHERE dec_s.declarant_id = d.id AND COALESCE(dec_s.is_void, 0) = 0 AND (dec_s.reference_no LIKE ? OR dec_s.slip_number LIKE ?)))`;
      params.push(`%${searchQuery.value}%`, `%${searchQuery.value}%`, `%${searchQuery.value}%`, `%${searchQuery.value}%`, `%${searchQuery.value}%`);
    }
    if (orgFilter.value) {
      sql += ` AND d.organization_id = ?`;
      params.push(orgFilter.value);
    }
    if (categoryFilter.value) {
      sql += ` AND o.category = ?`;
      params.push(categoryFilter.value);
    }
    if (lgaFilter.value) {
      sql += ` AND (o.lga = ? OR d.lga = ?)`;
      params.push(lgaFilter.value, lgaFilter.value);
    }
    if (yearFilter.value) {
      sql += ` AND strftime('%Y', ${dueExpr}) = ?`;
      params.push(String(yearFilter.value));
    }

    sql += ` ORDER BY effective_due_date ASC, o.name, d.full_name`;

    const rows = await db.select(sql, params);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    dueList.value = rows.map((r) => {
      const dueDate = new Date(r.effective_due_date + 'T00:00:00');
      const diffDays = Math.round((today - dueDate) / 86400000);
      const isOverdue = diffDays >= 0;
      const dueStatusText = isOverdue
        ? diffDays === 0
          ? 'Due today'
          : `${diffDays}d overdue`
        : `In ${Math.abs(diffDays)}d`;

      return {
        ...r,
        days_delta: diffDays,
        is_overdue: isOverdue,
        due_status_text: dueStatusText,
      };
    });
  } catch (err) {
    console.error('Failed to load declaration due list:', err);
    toast.error('Failed to load declaration due list: ' + String(err?.message || err));
  } finally {
    isLoading.value = false;
  }
}

function openReceiveModal(row) {
  receivingDeclarant.value = row;
  duplicateError.value = '';
  overrideDuplicate.value = false;
  overrideReason.value = '';
  receiveForm.value = {
    declaration_type: 'periodic',
    form_serial_number: '',
    date_issued: '',
    date_submitted: new Date().toISOString().slice(0, 10),
    date_sworn_to_court: '',
    copies: 1,
    notes: '',
  };
  showReceiveModal.value = true;
}

async function handleReceiveDeclaration() {
  if (!receivingDeclarant.value || isReceiving.value) return;
  if (overrideDuplicate.value && !overrideReason.value.trim()) {
    toast.warning('Please provide a reason for Director override.');
    return;
  }
  isReceiving.value = true;
  duplicateError.value = '';
  try {
    const result = await invoke('receive_declaration', {
      input: {
        declarant_id: receivingDeclarant.value.id,
        organization_id: receivingDeclarant.value.organization_id,
        declaration_type: receiveForm.value.declaration_type,
        form_serial_number: receiveForm.value.form_serial_number || '',
        date_issued: receiveForm.value.date_issued || '',
        date_submitted: receiveForm.value.date_submitted,
        date_sworn_to_court: receiveForm.value.date_sworn_to_court || null,
        copies: Number(receiveForm.value.copies) || 1,
        notes: receiveForm.value.notes || '',
        received_by_user_id: authStore.user?.id || null,
        received_by_name: authStore.user?.full_name || 'System',
        user_role: authStore.userRole,
        override_duplicate: overrideDuplicate.value,
        override_reason: overrideDuplicate.value ? overrideReason.value.trim() : null,
      },
    });

    const [officeName, issuingAuthorityName, signatureImage, printSignatureDefault, slipHeader] = await Promise.all([
      getOfficeName(),
      getIssuingAuthorityName(),
      getSignatureImage(),
      getPrintSignatureDefault(),
      getSlipHeaderSettings(),
    ]);

    const declSnap = receivingDeclarant.value;
    showReceiveModal.value = false;
    receivingDeclarant.value = null;
    toast.success(`Declaration received — Reference: ${result.reference_no}`);
    await loadData();

    slipPreviewData.value = {
      reference_no: result.reference_no,
      date_submitted: result.received_date,
      received_date: result.received_date,
      declarant_name: declSnap.full_name,
      staff_id: declSnap.staff_id || '',
      rank: declSnap.rank || '',
      grade_level: declSnap.grade_level || '',
      organization: declSnap.organization_name,
      department: declSnap.department || '',
      declaration_type: receiveForm.value.declaration_type,
      form_serial_number: receiveForm.value.form_serial_number,
      next_due_date: result.next_due_date,
      copies: result.copies || 1,
      received_by_name: authStore.user?.full_name || '',
      office_name: officeName,
      issuing_authority_name: issuingAuthorityName,
      signature_image: signatureImage,
      print_signature_default: printSignatureDefault,
      ...slipHeader,
    };
    showSlipPreview.value = true;
  } catch (error) {
    console.error('Failed to receive declaration:', error);
    const msg = String(error?.message || error);
    if (msg.includes('DUPLICATE_DECLARATION|')) {
      duplicateError.value = msg.split('DUPLICATE_DECLARATION|')[1];
    } else {
      toast.error('Failed to receive declaration: ' + msg);
    }
  } finally {
    isReceiving.value = false;
  }
}

async function exportToExcel() {
  if (dueList.value.length === 0) {
    toast.warning('No records to export');
    return;
  }
  const data = dueList.value.map((d) => ({
    'Reference No.': d.latest_reference_no || '',
    'Staff ID': d.staff_id || '',
    'Name': d.full_name,
    'Rank': d.rank || '',
    'Organization': d.organization_name,
    'Category': d.organization_category || '',
    'LGA': d.effective_lga || '',
    'Phone': d.phone || '',
    'Email': d.email || '',
    'Last Submitted': d.last_submitted_date || 'Never',
    'Next Due Date': d.effective_due_date || '',
    'Due Status': d.due_status_text,
    'Status': formatStatusLabel(d.status),
  }));
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(data);
  XLSX.utils.book_append_sheet(wb, ws, 'Declaration Due');
  await saveWorkbook(wb, `Declaration_Due_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getCellText(row, key) {
  switch (key) {
    case 'last_submitted_date': return row.last_submitted_date ? formatDate(row.last_submitted_date) : 'Never';
    case 'effective_due_date': return formatDate(row.effective_due_date);
    case 'status': return formatStatusLabel(row.status);
    default: return row[key] || '—';
  }
}

async function printList() {
  if (dueList.value.length === 0) {
    toast.warning('No records to print');
    return;
  }
  const cols = (visibleTableColumns.value.length > 0 ? visibleTableColumns.value : columns).filter(
    (c) => c.key !== 'actions'
  );
  const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
  const officeName = settingsStore.officeName || 'Code of Conduct Bureau, State Office';

  const headerCells = cols.map((c) => `<th>${escapeHtml(c.label)}</th>`).join('');
  const bodyRows = dueList.value
    .map(
      (r) =>
        `<tr>${cols.map((c) => `<td>${escapeHtml(getCellText(r, c.key))}</td>`).join('')}</tr>`
    )
    .join('');

  const html = `
    <div class="print-header">
      <h1>CODE OF CONDUCT BUREAU</h1>
      <p>${escapeHtml(officeName)}</p>
      <p><strong>Declaration Due (4-Year Cycle)</strong> — ${today}</p>
    </div>
    <table><thead><tr>${headerCells}</tr></thead><tbody>${bodyRows}</tbody></table>
    <div class="print-footer">
      <span>${escapeHtml(officeName)} · Total: ${dueList.value.length} (Overdue: ${dueList.value.filter((d) => d.is_overdue).length})</span>
      <span>Generated: ${today} by ${escapeHtml(authStore.user?.full_name || 'System')}</span>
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

onMounted(loadData);
</script>

<template>
  <div class="p-6 space-y-6">
    <!-- Header -->
    <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold text-text-primary">Declaration Due (4-Year)</h1>
        <p class="text-text-secondary mt-1">Declarants due to submit a fresh declaration</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button @click="exportToExcel" class="btn-secondary flex items-center gap-2">
          <Download class="w-4 h-4" />
          Export Excel
        </button>
        <button @click="printList" class="btn-secondary flex items-center gap-2">
          <Printer class="w-4 h-4" />
          Print List
        </button>
      </div>
    </div>

    <!-- Summary Cards -->
    <div class="grid grid-cols-1 sm:grid-cols-4 gap-4">
      <div class="card p-4">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Total in View</p>
            <p class="text-3xl font-bold text-text-primary mt-1">{{ dueList.length }}</p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-blue-100 flex items-center justify-center">
            <CalendarClock class="w-6 h-6 text-blue-600" />
          </div>
        </div>
      </div>
      <div class="card p-4">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Overdue</p>
            <p class="text-3xl font-bold text-red-600 mt-1">{{ dueList.filter((d) => d.is_overdue).length }}</p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-red-100 flex items-center justify-center">
            <AlertTriangle class="w-6 h-6 text-red-600" />
          </div>
        </div>
      </div>
      <div class="card p-4">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Upcoming (Next 90d)</p>
            <p class="text-3xl font-bold text-amber-600 mt-1">{{ dueList.filter((d) => !d.is_overdue).length }}</p>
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
            <p class="text-3xl font-bold text-text-primary mt-1">{{ new Set(dueList.map((d) => d.organization_id)).size }}</p>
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
        <select v-model="windowFilter" @change="loadData" class="input-field w-48">
          <option value="all_90">Overdue + Next 90 Days</option>
          <option value="overdue">Overdue Only</option>
          <option value="upcoming_30">Upcoming (30 Days)</option>
          <option value="upcoming_90">Upcoming (90 Days)</option>
        </select>
        <select v-model="orgFilter" @change="loadData" class="input-field w-52">
          <option value="">All Organizations</option>
          <option v-for="o in organizations" :key="o.id" :value="o.id">{{ o.name }}</option>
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
        <select v-model="yearFilter" @change="loadData" class="input-field w-32">
          <option value="">All Years</option>
          <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
        </select>
      </div>
    </div>

    <!-- Table -->
    <div class="card">
      <DataTable
        table-key="declaration_due"
        :default-visible-keys="defaultVisibleColumnKeys"
        :locked-keys="['full_name', 'actions']"
        :columns="columns"
        :data="dueList"
        :loading="isLoading"
        :empty-message="'No declarants currently due for redeclaration in this window'"
        :empty-icon="CalendarClock"
        :row-key="'id'"
        :hoverable="true"
        :striped="true"
        @update:visible-columns="visibleTableColumns = $event"
      >
        <template #latest_reference_no="{ row }">
          <span class="font-mono text-xs text-primary font-medium">{{ row.latest_reference_no || '—' }}</span>
        </template>
        <template #full_name="{ row }">
          <div>
            <p class="font-medium text-text-primary leading-tight">{{ row.full_name }}</p>
            <p class="text-xs text-text-secondary mt-0.5">{{ row.staff_id || 'No Staff ID' }}</p>
          </div>
        </template>
        <template #rank="{ row }">
          <span>{{ row.rank || '—' }}</span>
        </template>
        <template #organization_name="{ row }">
          <span class="block max-w-[220px] truncate" :title="row.organization_name">{{ row.organization_name }}</span>
        </template>
        <template #last_submitted_date="{ row }">
          <span class="whitespace-nowrap">{{ row.last_submitted_date ? formatDate(row.last_submitted_date) : 'Never' }}</span>
        </template>
        <template #effective_due_date="{ row }">
          <span class="font-medium whitespace-nowrap" :class="row.is_overdue ? 'text-red-600' : 'text-amber-700'">
            {{ formatDate(row.effective_due_date) }}
          </span>
        </template>
        <template #due_status_text="{ row }">
          <span class="text-xs font-semibold whitespace-nowrap" :class="row.is_overdue ? 'text-red-600' : 'text-amber-700'">
            {{ row.due_status_text }}
          </span>
        </template>
        <template #status="{ row }">
          <span :class="['status-pill', getStatusClass(row.status)]">{{ formatStatusLabel(row.status) }}</span>
        </template>
        <template #actions="{ row }">
          <div class="flex items-center gap-1">
            <button
              v-if="canReceive"
              @click="openReceiveModal(row)"
              class="btn-ghost p-1.5 text-primary hover:bg-green-50"
              title="Receive Declaration"
            >
              <FilePlus2 class="w-4 h-4" />
            </button>
            <button
              @click="router.push(`/declarants/${row.id}`)"
              class="btn-ghost p-1.5 text-text-secondary hover:text-primary"
              title="View Declarant"
            >
              <Eye class="w-4 h-4" />
            </button>
          </div>
        </template>
      </DataTable>
    </div>

    <!-- Receive Declaration Modal -->
    <Modal v-model="showReceiveModal" title="Receive Fresh Declaration" size="lg">
      <form @submit.prevent="handleReceiveDeclaration" id="due-receive-form" class="space-y-4">
        <div v-if="receivingDeclarant" class="p-3 bg-green-50 border border-green-200 rounded-lg">
          <p class="text-sm font-medium text-green-800">{{ receivingDeclarant.full_name }}</p>
          <p class="text-xs text-green-700">
            {{ receivingDeclarant.organization_name }} ·
            {{ receivingDeclarant.latest_reference_no || receivingDeclarant.staff_id || 'No Reference/Staff ID' }}
          </p>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label class="label-field">Declaration Type *</label>
            <select v-model="receiveForm.declaration_type" class="input-field" required>
              <option value="periodic">Periodic (4-Year Cycle)</option>
              <option value="entry">Entry (New Officer)</option>
              <option value="exit">Exit (Leaving Service)</option>
            </select>
          </div>
          <div>
            <label class="label-field">Form Serial Number</label>
            <input v-model="receiveForm.form_serial_number" type="text" class="input-field" placeholder="Optional" />
          </div>
          <div>
            <label class="label-field">Date Submitted *</label>
            <input v-model="receiveForm.date_submitted" type="date" class="input-field" required />
          </div>
          <div>
            <label class="label-field">Date Sworn to Court</label>
            <input v-model="receiveForm.date_sworn_to_court" type="date" class="input-field" />
          </div>
          <div>
            <label class="label-field">Copies *</label>
            <input v-model.number="receiveForm.copies" type="number" class="input-field" min="1" max="10" required />
          </div>
        </div>

        <div>
          <label class="label-field">Notes</label>
          <textarea v-model="receiveForm.notes" rows="2" class="input-field" placeholder="Optional notes" />
        </div>

        <div v-if="duplicateError" class="p-3 bg-red-50 border border-red-200 rounded-lg space-y-2 text-sm">
          <p class="text-red-800">{{ duplicateError }}</p>
          <div v-if="authStore.isDirector" class="pt-2 border-t border-red-200 space-y-2">
            <label class="flex items-center gap-2 text-red-900 font-medium cursor-pointer">
              <input type="checkbox" v-model="overrideDuplicate" class="w-4 h-4 rounded border-red-300 text-primary" />
              Director Override
            </label>
            <textarea
              v-if="overrideDuplicate"
              v-model="overrideReason"
              rows="2"
              class="input-field"
              placeholder="Override reason..."
              required
            />
          </div>
        </div>
      </form>
      <template #footer>
        <button type="button" @click="showReceiveModal = false" :disabled="isReceiving" class="btn-secondary">Cancel</button>
        <button type="submit" form="due-receive-form" :disabled="isReceiving" class="btn-primary">
          <Plus class="w-4 h-4 mr-1" />
          {{ isReceiving ? 'Submitting...' : 'Submit & Generate Slip' }}
        </button>
      </template>
    </Modal>

    <SlipPreview
      v-model="showSlipPreview"
      :slip-data="slipPreviewData"
      @printed="audit.printSlip(slipPreviewData?.reference_no || '', slipPreviewData?.reference_no || '', slipPreviewData?.declarant_name || '')"
    />
  </div>
</template>
