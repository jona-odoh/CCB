<script setup>
import { ref, onMounted, computed } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { db } from '@/services/db';
import { audit } from '@/services/audit';
import DataTable from '@/components/DataTable.vue';
import Modal from '@/components/Modal.vue';
import SlipPreview from '@/components/SlipPreview.vue';
import * as slipService from '@/services/slip';
import { toast } from '@/composables/useToast';
import { formatTypeLabel } from '@/utils/labels';
import {
  FileText,
  Search,
  Filter,
  Calendar,
  Eye,
  Printer,
  ChevronDown,
} from 'lucide-vue-next';

const router = useRouter();
const authStore = useAuthStore();
const canManage = computed(() => authStore.isAdmin || authStore.isDirector || authStore.isRegistry);

const isLoading = ref(false);
const searchQuery = ref('');
const typeFilter = ref('');
const dateFrom = ref('');
const dateTo = ref('');
const declarations = ref([]);
const slipPreviewData = ref(null);
const showSlipPreview = ref(false);
const reprintSlipNumber = ref('');

const columns = [
  { key: 'reference_no', label: 'Reference No', sortable: true },
  { key: 'declarant_name', label: 'Declarant', sortable: true },
  { key: 'organization_name', label: 'Organization', sortable: true },
  { key: 'declaration_type', label: 'Type', sortable: true },
  { key: 'date_submitted', label: 'Date Submitted', sortable: true },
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

async function handleReprint(refNo) {
  reprintSlipNumber.value = refNo;

  try {
    // Find the declaration by reference_no or slip_number
    const declaration = declarations.value.find(
      d => d.reference_no === refNo || d.slip_number === refNo
    );
    if (!declaration) {
      toast.error('Declaration not found');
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
  const officeName = await slipService.getOfficeName();
  const issuingAuthorityName = await slipService.getIssuingAuthorityName();
  const issuingAuthorityTitle = await slipService.getIssuingAuthorityTitle();
  const signatureImage = await slipService.getSignatureImage();
  const printSignatureDefault = await slipService.getPrintSignatureDefault();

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
    issuing_authority_title: issuingAuthorityTitle,
    signature_image: signatureImage,
    print_signature_default: printSignatureDefault,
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
        :columns="columns"
        :data="declarations"
        :loading="isLoading"
        :empty-message="'No declarations found'"
        :empty-icon="FileText"
        :row-key="'id'"
        :hoverable="true"
        :striped="true"
      >
        <template #declaration_type="{ row }">
          <span>{{ formatTypeLabel(row.declaration_type) }}</span>
        </template>
        <template #date_submitted="{ row }">
          <span>{{ formatDate(row.date_submitted) }}</span>
        </template>
        <template #next_due_date="{ row }">
          <span>{{ formatDate(row.next_due_date) }}</span>
        </template>
        <template #actions="{ row }">
          <div class="flex items-center gap-1">
            <button
              @click="handleReprint(row.reference_no || row.slip_number)"
              class="btn-ghost p-1.5 text-primary hover:bg-green-50"
              title="Print/Reprint Slip"
            >
              <Printer class="w-4 h-4" />
            </button>
            <button
              @click="router.push({ name: 'DeclarantView', params: { id: row.declarant_id } })"
              class="btn-ghost p-1.5 text-text-secondary hover:text-primary"
              title="View Declarant"
            >
              <ChevronDown class="w-4 h-4" />
            </button>
          </div>
        </template>
      </DataTable>
    </div>

    <!-- Slip Preview Modal -->
    <SlipPreview
      v-model="showSlipPreview"
      :slip-data="slipPreviewData"
      @printed="audit.printSlip(slipPreviewData?.reference_no || '', slipPreviewData?.reference_no || '', slipPreviewData?.declarant_name || '')"
    />
  </div>
</template>