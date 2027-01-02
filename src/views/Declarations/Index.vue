<script setup>
import { ref, onMounted, computed } from 'vue';
import { useRouter } from 'vue-router';
import { invoke } from '@tauri-apps/api/core';
import { useAuthStore } from '@/stores/auth';
import { useLicenseStore } from '@/stores/license';
import { db } from '@/services/db';
import { audit } from '@/services/audit';
import DataTable from '@/components/DataTable.vue';
import Modal from '@/components/Modal.vue';
import SlipPreview from '@/components/SlipPreview.vue';
import * as slipService from '@/services/slip';
import { printHtml } from '@/services/print';
import { saveWorkbook } from '@/services/files';
import { useSettingsStore } from '@/stores/settings';
import * as XLSX from 'xlsx';
import { toast } from '@/composables/useToast';
import { formatTypeLabel } from '@/utils/labels';
import {
  FileText,
  Search,
  Filter,
  Calendar,
  Download,
  Eye,
  Edit,
  Printer,
  ChevronDown,
  Ban,
} from 'lucide-vue-next';

const router = useRouter();
const authStore = useAuthStore();
const settingsStore = useSettingsStore();
const licenseStore = useLicenseStore();
const canManage = computed(() => (authStore.isAdmin || authStore.isDirector || authStore.isRegistry) && !licenseStore.isReadOnly);
const canVoid = computed(() => (authStore.isDirector || authStore.isAdmin) && !licenseStore.isReadOnly);

const isLoading = ref(false);
const searchQuery = ref('');
const typeFilter = ref('');
const dateFrom = ref('');
const dateTo = ref('');
const declarations = ref([]);
const slipPreviewData = ref(null);
const showSlipPreview = ref(false);
const reprintSlipNumber = ref('');
const showVoidModal = ref(false);
const voidingDecl = ref(null);
const voidReason = ref('');
const isVoiding = ref(false);
const showEditModal = ref(false);
const editingDecl = ref(null);
const editForm = ref({ date_sworn_to_court: '', notes: '' });
const isSavingEdit = ref(false);

const columns = [
  { key: 'reference_no', label: 'Reference No', sortable: true },
  { key: 'declarant_name', label: 'Declarant', sortable: true },
  { key: 'organization_name', label: 'Organization', sortable: true },
  { key: 'declaration_type', label: 'Type', sortable: true },
  { key: 'date_submitted', label: 'Date Submitted', sortable: true },
  { key: 'date_sworn_to_court', label: 'Date Sworn to Court', sortable: true },
  { key: 'received_by_name', label: 'Received By', sortable: true },
  { key: 'next_due_date', label: 'Next Due', sortable: true },
  { key: 'actions', label: 'Actions', sortable: false },
];

async function loadDeclarations() {
  isLoading.value = true;
  try {
    let sql = `
      SELECT
        d.*,
        dec.full_name as declarant_name,
        o.name as organization_name
      FROM declarations d
      JOIN declarants dec ON dec.id = d.declarant_id
      JOIN organizations o ON o.id = d.organization_id
      WHERE 1=1
    `;
    const params = [];

    if (searchQuery.value) {
      sql += ` AND (d.slip_number LIKE ? OR d.reference_no LIKE ? OR dec.full_name LIKE ?)`;
      params.push(`%${searchQuery.value}%`, `%${searchQuery.value}%`, `%${searchQuery.value}%`);
    }
    if (typeFilter.value) {
      sql += ` AND d.declaration_type = ?`;
      params.push(typeFilter.value);
    }
    if (dateFrom.value) {
      sql += ` AND d.date_submitted >= ?`;
      params.push(dateFrom.value);
    }
    if (dateTo.value) {
      sql += ` AND d.date_submitted <= ?`;
      params.push(dateTo.value);
    }

    sql += ` ORDER BY d.date_submitted DESC`;

    const rows = await db.select(sql, params);
    declarations.value = rows;
  } catch (error) {
    console.error('Failed to load declarations:', error);
  } finally {
    isLoading.value = false;
  }
}

function openVoidModal(decl) {
  voidingDecl.value = decl;
  voidReason.value = '';
  showVoidModal.value = true;
}

function openEditModal(decl) {
  editingDecl.value = decl;
  editForm.value = {
    date_sworn_to_court: decl.date_sworn_to_court || '',
    notes: decl.notes || '',
  };
  showEditModal.value = true;
}

async function handleSaveEdit() {
  if (!editingDecl.value || isSavingEdit.value) return;
  isSavingEdit.value = true;
  try {
    const now = db.nowISO();
    await db.execute(
      `UPDATE declarations SET date_sworn_to_court = ?, notes = ?, updated_at = ? WHERE id = ?`,
      [
        editForm.value.date_sworn_to_court || null,
        editForm.value.notes || '',
        now,
        editingDecl.value.id,
      ]
    );
    await audit.update('declaration', editingDecl.value.id, {
      date_sworn_to_court: editForm.value.date_sworn_to_court || null,
      notes: editForm.value.notes || '',
    });
    showEditModal.value = false;
    editingDecl.value = null;
    toast.success('Declaration updated');
    await loadDeclarations();
  } catch (error) {
    console.error('Failed to update declaration:', error);
    toast.error('Failed to update declaration: ' + String(error?.message || error));
  } finally {
    isSavingEdit.value = false;
  }
}

async function handleVoidDeclaration() {
  if (!voidingDecl.value || isVoiding.value) return;
  if (!voidReason.value.trim()) {
    toast.warning('Please enter a reason for voiding this declaration.');
    return;
  }
  isVoiding.value = true;
  try {
    const res = await invoke('void_declaration', {
      input: {
        declaration_id: voidingDecl.value.id,
        reason: voidReason.value.trim(),
        voided_by_user_id: authStore.user?.id || null,
        voided_by_name: authStore.user?.full_name || 'System',
        user_role: authStore.userRole,
      },
    });
    showVoidModal.value = false;
    voidingDecl.value = null;
    voidReason.value = '';
    toast.success(`Declaration ${res.reference_no} voided (reference remains burned).`);
    await loadDeclarations();
  } catch (error) {
    console.error('Failed to void declaration:', error);
    toast.error('Failed to void declaration: ' + String(error?.message || error));
  } finally {
    isVoiding.value = false;
  }
}

async function handleReprint(refNo) {
  reprintSlipNumber.value = refNo;

  try {
    const declaration = declarations.value.find(
      d => d.reference_no === refNo || d.slip_number === refNo
    );
    if (!declaration) {
      toast.error('Declaration not found');
      return;
    }
    if (declaration.is_void) {
      toast.warning('Cannot print slip for a voided declaration.');
      return;
    }

    // Get full slip data
    const slipData = await buildSlipData(declaration);
    slipPreviewData.value = slipData;
    showSlipPreview.value = true;
  } catch (error) {
    console.error('Failed to prepare slip for reprint:', error);
    toast.error('Failed to load slip for reprint: ' + String(error?.message || error));
  }
}

async function buildSlipData(declaration) {
  const declarant = await db.selectOne(
    `SELECT * FROM declarants WHERE id = ?`,
    [declaration.declarant_id]
  );
  const [officeName, issuingAuthorityName, signatureImage, printSignatureDefault, slipHeader] = await Promise.all([
    slipService.getOfficeName(),
    slipService.getIssuingAuthorityName(),
    slipService.getSignatureImage(),
    slipService.getPrintSignatureDefault(),
    slipService.getSlipHeaderSettings(),
  ]);

  return {
    reference_no: declaration.reference_no || declaration.slip_number,
    date_submitted: declaration.date_submitted,
    received_date: declaration.received_date || declaration.date_submitted,
    declarant_name: declarant?.full_name || declaration.declarant_name,
    staff_id: declarant?.staff_id || '',
    rank: declarant?.rank || '',
    grade_level: declarant?.grade_level || '',
    organization: declaration.organization_name,
    department: declarant?.department || '',
    declaration_type: declaration.declaration_type,
    form_serial_number: declaration.form_serial_number || '',
    next_due_date: declaration.next_due_date,
    copies: declaration.copies || 1,
    received_by_name: declaration.received_by_name,
    office_name: officeName,
    issuing_authority_name: issuingAuthorityName,
    signature_image: signatureImage,
    print_signature_default: printSignatureDefault,
    ...slipHeader,
  };
}

function formatDate(dateStr) {
  if (!dateStr) return '—';
  return new Date(dateStr + 'T00:00:00').toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatDeclarationType(type) {
  switch (type) {
    case 'entry': return 'Entry (4 Years)';
    case 'periodic': return 'Periodic (4 Years)';
    case 'exit': return 'Exit';
    default: return type;
  }
}

async function exportDeclarations() {
  if (declarations.value.length === 0) {
    toast.warning('No declarations to export');
    return;
  }
  const data = declarations.value.map((d) => ({
    'Reference No.': d.reference_no || d.slip_number || '',
    'Declarant': d.declarant_name || '',
    'Organization': d.organization_name || '',
    'Type': formatTypeLabel(d.declaration_type),
    'Date Submitted': d.date_submitted || '',
    'Date Sworn to Court': d.date_sworn_to_court || '',
    'Received By': d.received_by_name || '',
    'Next Due': d.is_void ? 'VOID' : (d.next_due_date || ''),
    'Status': d.is_void ? `Void (${d.void_reason || ''})` : 'Active',
  }));
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(data);
  XLSX.utils.book_append_sheet(wb, ws, 'Declarations');
  await saveWorkbook(wb, `Declarations_Export_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

async function printDeclarationsRegister() {
  if (declarations.value.length === 0) {
    toast.warning('No declarations to print');
    return;
  }
  const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
  const officeName = settingsStore.officeName || 'Code of Conduct Bureau, State Office';
  const rows = declarations.value
    .map(
      (d, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td>${d.reference_no || d.slip_number || '—'}</td>
        <td>${d.declarant_name || '—'}</td>
        <td>${d.organization_name || '—'}</td>
        <td>${formatTypeLabel(d.declaration_type)}</td>
        <td>${formatDate(d.date_submitted)}</td>
        <td>${formatDate(d.date_sworn_to_court)}</td>
        <td>${d.is_void ? 'Void' : formatDate(d.next_due_date)}</td>
      </tr>`
    )
    .join('');

  const html = `
    <div class="print-header">
      <h1>CODE OF CONDUCT BUREAU</h1>
      <p>${officeName}</p>
      <p><strong>Declarations Register</strong> — ${today} (${declarations.value.length} records)</p>
    </div>
    <table>
      <thead>
        <tr>
          <th>S/N</th>
          <th>Reference No.</th>
          <th>Declarant</th>
          <th>Organization</th>
          <th>Type</th>
          <th>Date Submitted</th>
          <th>Date Sworn to Court</th>
          <th>Next Due</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="print-footer">
      <span>${officeName} · Total Declarations: ${declarations.value.length}</span>
      <span>Generated: ${today} by ${authStore.user?.full_name || 'System'}</span>
    </div>
  `;
  await printHtml({ html, orientation: 'landscape' });
}

// Check for reprint query param on mount
onMounted(async () => {
  await loadDeclarations();

  // Check for reprint from router query
  const route = router.currentRoute.value;
  if (route.query.reprint) {
    await handleReprint(route.query.reprint);
    // Clear query
    router.replace({ path: '/declarations', query: {} });
  }
});
</script>

<template>
  <div class="p-6 space-y-6">
    <!-- Header -->
    <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold text-text-primary">Declarations</h1>
        <p class="text-text-secondary mt-1">View and manage asset declaration records</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button @click="exportDeclarations" class="btn-secondary flex items-center gap-2">
          <Download class="w-4 h-4" />
          Export Excel
        </button>
        <button @click="printDeclarationsRegister" class="btn-secondary flex items-center gap-2">
          <Printer class="w-4 h-4" />
          Print Register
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
            @keyup.enter="loadDeclarations"
            type="text"
            placeholder="Ref no, declarant..."
            class="input-field pl-10"
          />
        </div>
        <select v-model="typeFilter" @change="loadDeclarations" class="input-field w-48">
          <option value="">All Types</option>
          <option value="entry">Entry</option>
          <option value="periodic">Periodic</option>
          <option value="exit">Exit</option>
        </select>
        <input
          v-model="dateFrom"
          @change="loadDeclarations"
          type="date"
          class="input-field w-40"
          placeholder="From"
        />
        <input
          v-model="dateTo"
          @change="loadDeclarations"
          type="date"
          class="input-field w-40"
          placeholder="To"
        />
      </div>
    </div>

    <!-- Table -->
    <div class="card">
      <DataTable
        table-key="declarations"
        :locked-keys="['reference_no', 'actions']"
        :columns="columns"
        :data="declarations"
        :loading="isLoading"
        :empty-message="'No declarations found'"
        :empty-icon="FileText"
        :row-key="'id'"
        :hoverable="true"
        :striped="true"
      >
        <template #reference_no="{ row }">
          <div>
            <span class="font-mono text-sm" :class="row.is_void ? 'line-through text-text-secondary' : 'text-primary'">
              {{ row.reference_no || row.slip_number }}
            </span>
            <div v-if="row.is_void" class="mt-0.5 flex items-center gap-1.5">
              <span class="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-red-100 text-red-700">Void</span>
              <span class="text-xs text-red-700 truncate max-w-[180px]" :title="row.void_reason">{{ row.void_reason }}</span>
            </div>
          </div>
        </template>
        <template #declaration_type="{ row }">
          <span>{{ formatTypeLabel(row.declaration_type) }}</span>
        </template>
        <template #date_submitted="{ row }">
          <span>{{ formatDate(row.date_submitted) }}</span>
        </template>
        <template #date_sworn_to_court="{ row }">
          <span>{{ formatDate(row.date_sworn_to_court) }}</span>
        </template>
        <template #next_due_date="{ row }">
          <span>{{ row.is_void ? '—' : formatDate(row.next_due_date) }}</span>
        </template>
        <template #actions="{ row }">
          <div class="flex items-center gap-1">
            <button
              v-if="!row.is_void"
              @click="handleReprint(row.reference_no || row.slip_number)"
              class="btn-ghost p-1.5 text-primary hover:bg-green-50"
              title="Print/Reprint Slip"
            >
              <Printer class="w-4 h-4" />
            </button>
            <button
              v-if="canManage && !row.is_void"
              @click="openEditModal(row)"
              class="btn-ghost p-1.5 text-text-secondary hover:text-blue-600"
              title="Edit Declaration Details"
            >
              <Edit class="w-4 h-4" />
            </button>
            <button
              @click="router.push({ name: 'DeclarantView', params: { id: row.declarant_id } })"
              class="btn-ghost p-1.5 text-text-secondary hover:text-primary"
              title="View Declarant"
            >
              <Eye class="w-4 h-4" />
            </button>
            <button
              v-if="canVoid && !row.is_void"
              @click="openVoidModal(row)"
              class="btn-ghost p-1.5 text-text-secondary hover:text-red-600"
              title="Void Declaration"
            >
              <Ban class="w-4 h-4" />
            </button>
          </div>
        </template>
      </DataTable>
    </div>

    <!-- Edit Declaration Modal -->
    <Modal v-model="showEditModal" title="Edit Declaration Details" size="md">
      <div v-if="editingDecl" class="space-y-4">
        <div class="p-3 bg-gray-50 border border-border rounded-lg text-sm">
          <p class="font-mono font-medium text-primary">{{ editingDecl.reference_no || editingDecl.slip_number }}</p>
          <p class="text-xs text-text-secondary mt-0.5">{{ editingDecl.declarant_name }} · Submitted {{ formatDate(editingDecl.date_submitted) }}</p>
        </div>
        <div>
          <label class="label-field">Date Sworn to Court</label>
          <input v-model="editForm.date_sworn_to_court" type="date" class="input-field" />
        </div>
        <div>
          <label class="label-field">Notes</label>
          <textarea v-model="editForm.notes" rows="3" class="input-field" placeholder="Declaration notes..." />
        </div>
      </div>
      <template #footer>
        <button type="button" @click="showEditModal = false" :disabled="isSavingEdit" class="btn-secondary">Cancel</button>
        <button type="button" @click="handleSaveEdit" :disabled="isSavingEdit" class="btn-primary">
          {{ isSavingEdit ? 'Saving...' : 'Save Changes' }}
        </button>
      </template>
    </Modal>

    <!-- Void Declaration Modal -->
    <Modal v-model="showVoidModal" title="Void Declaration" size="md">
      <div v-if="voidingDecl" class="space-y-4">
        <div class="p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-900">
          <p class="font-semibold">Reference: <span class="font-mono">{{ voidingDecl.reference_no || voidingDecl.slip_number }}</span></p>
          <p class="mt-1">Voiding marks this declaration invalid and recalculates the declarant's status. The reference number remains permanently burned and will never be reused.</p>
        </div>
        <div>
          <label class="label-field">Reason for Voiding *</label>
          <textarea
            v-model="voidReason"
            rows="3"
            class="input-field"
            placeholder="e.g. Duplicate declaration / wrong declarant..."
            required
          />
        </div>
      </div>
      <template #footer>
        <button type="button" @click="showVoidModal = false" :disabled="isVoiding" class="btn-secondary">Cancel</button>
        <button type="button" @click="handleVoidDeclaration" :disabled="isVoiding || !voidReason.trim()" class="btn-danger">
          {{ isVoiding ? 'Voiding...' : 'Confirm Void' }}
        </button>
      </template>
    </Modal>

    <!-- Slip Preview Modal -->
    <SlipPreview
      v-model="showSlipPreview"
      :slip-data="slipPreviewData"
      @printed="audit.printSlip(slipPreviewData?.reference_no || '', slipPreviewData?.reference_no || '', slipPreviewData?.declarant_name || '')"
    />
  </div>
</template>