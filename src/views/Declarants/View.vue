<script setup>
import { ref, onMounted, computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { invoke } from '@tauri-apps/api/core';
import { useAuthStore } from '@/stores/auth';
import { useLicenseStore } from '@/stores/license';
import { db } from '@/services/db';
import { audit } from '@/services/audit';
import { toast } from '@/composables/useToast';
import { formatStatusLabel } from '@/utils/labels';
import Modal from '@/components/Modal.vue';
import SlipPreview from '@/components/SlipPreview.vue';
import router from '@/router';
import {
  Users,
  ArrowLeft,
  FileText,
  Plus,
  Calendar,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Eye,
  Edit,
  ChevronDown,
  UserCheck,
  Ban,
} from 'lucide-vue-next';
import { generateReference, getOfficeName, formatDeclarationType, getIssuingAuthorityName, getSignatureImage, getPrintSignatureDefault, getSlipHeaderSettings } from '@/services/slip';

const route = useRoute();
const authStore = useAuthStore();
const licenseStore = useLicenseStore();
const canManage = computed(() => (authStore.isAdmin || authStore.isDirector || authStore.isRegistry) && !licenseStore.isReadOnly);
const canVerify = computed(() => (authStore.isAdmin || authStore.isDirector || authStore.isVerification) && !licenseStore.isReadOnly);
const canVoid = computed(() => (authStore.isDirector || authStore.isAdmin) && !licenseStore.isReadOnly);

const declarantId = route.params.id;
const isLoading = ref(false);
const declarant = ref(null);
const declarations = ref([]);
const verifications = ref([]);
const organizations = ref([]);
const showReceiveModal = ref(false);
const isReceiving = ref(false);
const duplicateError = ref('');
const overrideDuplicate = ref(false);
const overrideReason = ref('');
const showVoidModal = ref(false);
const voidingDecl = ref(null);
const voidReason = ref('');
const isVoiding = ref(false);
const showEditDeclModal = ref(false);
const editingDecl = ref(null);
const editDeclForm = ref({ date_sworn_to_court: '', notes: '' });
const isSavingDeclEdit = ref(false);
const showVerifyModal = ref(false);
const isVerifying = ref(false);
const verifyForm = ref({
  result: 'verified',
  notes: '',
});
const showSlipPreview = ref(false);
const slipPreviewData = ref(null);
const receiveForm = ref({
  declarant_id: '',
  organization_id: '',
  declaration_type: 'periodic',
  form_serial_number: '',
  date_issued: '',
  date_submitted: new Date().toISOString().slice(0, 10),
  date_sworn_to_court: '',
  notes: '',
  copies: 1,
});

const latestActiveRefNo = computed(() => {
  const active = declarations.value.find((d) => !d.is_void);
  return active ? (active.reference_no || active.slip_number || '') : '';
});

const stats = computed(() => {
  if (!declarant.value) return { total: 0, submitted: 0, pending: 0 };
  const total = declarations.value.length;
  const submitted = declarations.value.filter(d => d.verification_status === 'verified').length;
  const pending = declarations.value.filter(d => d.verification_status === 'pending').length;
  return { total, submitted, pending };
});

async function loadDeclarant() {
  isLoading.value = true;
  try {
    const decl = await db.selectOne(
      `SELECT d.*, o.name as organization_name
       FROM declarants d
       JOIN organizations o ON o.id = d.organization_id
       WHERE d.id = ? AND d.deleted_at IS NULL`,
      [declarantId]
    );
    if (!decl) {
      router.push('/declarants');
      return;
    }
    declarant.value = decl;

    const decls = await db.select(
      `SELECT * FROM declarations WHERE declarant_id = ? ORDER BY date_submitted DESC`,
      [declarantId]
    );
    declarations.value = decls;

    // Load verifications
    const vers = await db.select(
      `SELECT * FROM verifications WHERE declarant_id = ? ORDER BY verified_date DESC`,
      [declarantId]
    );
    verifications.value = vers;

    const orgs = await db.select(
      `SELECT id, name, category, code, lga FROM organizations WHERE deleted_at IS NULL ORDER BY name`
    );
    organizations.value = orgs;

    // Pre-fill receive form
    receiveForm.value.declarant_id = decl.id;
    receiveForm.value.organization_id = decl.organization_id;
  } catch (error) {
    console.error('Failed to load declarant:', error);
    router.push('/declarants');
  } finally {
    isLoading.value = false;
  }
}

function openReceiveModal() {
  if (!declarant.value) return;
  duplicateError.value = '';
  overrideDuplicate.value = false;
  overrideReason.value = '';
  receiveForm.value = {
    declarant_id: declarant.value.id,
    organization_id: declarant.value.organization_id,
    declaration_type: 'periodic',
    form_serial_number: '',
    date_issued: '',
    date_submitted: new Date().toISOString().slice(0, 10),
    date_sworn_to_court: '',
    notes: '',
    copies: 1,
  };
  showReceiveModal.value = true;
}

function openEditDeclModal(decl) {
  editingDecl.value = decl;
  editDeclForm.value = {
    date_sworn_to_court: decl.date_sworn_to_court || '',
    notes: decl.notes || '',
  };
  showEditDeclModal.value = true;
}

async function handleSaveDeclEdit() {
  if (!editingDecl.value || isSavingDeclEdit.value) return;
  isSavingDeclEdit.value = true;
  try {
    const now = db.nowISO();
    await db.execute(
      `UPDATE declarations SET date_sworn_to_court = ?, notes = ?, updated_at = ? WHERE id = ?`,
      [
        editDeclForm.value.date_sworn_to_court || null,
        editDeclForm.value.notes || '',
        now,
        editingDecl.value.id,
      ]
    );
    await audit.update('declaration', editingDecl.value.id, {
      date_sworn_to_court: editDeclForm.value.date_sworn_to_court || null,
      notes: editDeclForm.value.notes || '',
    });
    showEditDeclModal.value = false;
    editingDecl.value = null;
    toast.success('Declaration updated');
    await loadDeclarant();
  } catch (error) {
    console.error('Failed to update declaration:', error);
    toast.error('Failed to update declaration: ' + String(error?.message || error));
  } finally {
    isSavingDeclEdit.value = false;
  }
}

function openVoidModal(decl) {
  voidingDecl.value = decl;
  voidReason.value = '';
  showVoidModal.value = true;
}

function openVerifyModal() {
  if (!declarant.value) return;
  verifyForm.value = { result: 'verified', notes: '' };
  showVerifyModal.value = true;
}

async function handleRecordVerification() {
  if (!declarant.value || isVerifying.value) return;
  isVerifying.value = true;
  try {
    const res = await invoke('record_verification', {
      input: {
        declarant_id: declarant.value.id,
        result: verifyForm.value.result,
        notes: verifyForm.value.notes || '',
        verified_date: db.todayISO(),
        verified_by_user_id: authStore.user?.id || null,
        verified_by_name: authStore.user?.full_name || 'System',
        user_role: authStore.userRole,
      },
    });
    showVerifyModal.value = false;
    toast.success(`Asset verification recorded (${formatStatusLabel(verifyForm.value.result)}). Next verification: ${formatDate(res.next_verification_due)}`);
    await loadDeclarant();
  } catch (error) {
    console.error('Failed to record verification:', error);
    toast.error('Failed to record verification: ' + String(error?.message || error));
  } finally {
    isVerifying.value = false;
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
    await loadDeclarant();
  } catch (error) {
    console.error('Failed to void declaration:', error);
    toast.error('Failed to void declaration: ' + String(error?.message || error));
  } finally {
    isVoiding.value = false;
  }
}

async function handleReceiveDeclaration() {
  if (isReceiving.value) return;
  if (overrideDuplicate.value && !overrideReason.value.trim()) {
    toast.warning('Please provide a reason for Director override.');
    return;
  }
  isReceiving.value = true;
  duplicateError.value = '';

  try {
    const result = await invoke('receive_declaration', {
      input: {
        declarant_id: receiveForm.value.declarant_id,
        organization_id: receiveForm.value.organization_id,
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

    showReceiveModal.value = false;
    overrideDuplicate.value = false;
    overrideReason.value = '';
    toast.success(`Declaration received — Reference: ${result.reference_no}`);
    await loadDeclarant();

    slipPreviewData.value = {
      reference_no: result.reference_no,
      date_submitted: result.received_date,
      received_date: result.received_date,
      declarant_name: declarant.value?.full_name,
      staff_id: declarant.value?.staff_id || '',
      rank: declarant.value?.rank || '',
      grade_level: declarant.value?.grade_level || '',
      organization: declarant.value?.organization_name,
      department: declarant.value?.department || '',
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

async function reprintSlip(decl) {
  try {
    const [officeName, issuingAuthorityName, signatureImage, printSignatureDefault, slipHeader] = await Promise.all([
      getOfficeName(),
      getIssuingAuthorityName(),
      getSignatureImage(),
      getPrintSignatureDefault(),
      getSlipHeaderSettings(),
    ]);
    slipPreviewData.value = {
      reference_no: decl.reference_no || decl.slip_number,
      date_submitted: decl.date_submitted,
      received_date: decl.received_date || decl.date_submitted,
      declarant_name: declarant.value?.full_name,
      staff_id: declarant.value?.staff_id || '',
      rank: declarant.value?.rank || '',
      grade_level: declarant.value?.grade_level || '',
      organization: declarant.value?.organization_name,
      department: declarant.value?.department || '',
      declaration_type: decl.declaration_type,
      form_serial_number: decl.form_serial_number || '',
      next_due_date: decl.next_due_date,
      copies: decl.copies || 1,
      received_by_name: decl.received_by_name || '',
      office_name: officeName,
      issuing_authority_name: issuingAuthorityName,
      signature_image: signatureImage,
      print_signature_default: printSignatureDefault,
      ...slipHeader,
    };
    showSlipPreview.value = true;
  } catch (error) {
    console.error('Failed to prepare slip:', error);
    toast.error('Failed to load slip: ' + String(error?.message || error));
  }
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

function getVerificationStatusClass(status) {
  switch (status) {
    case 'verified': return 'bg-status-verified-bg text-status-verified-text';
    case 'queried': return 'bg-status-queried-bg text-status-queried-text';
    default: return 'bg-status-overdue-bg text-status-overdue-text';
  }
}

function goBack() {
  router.push('/declarants');
}

onMounted(() => {
  loadDeclarant();
});
</script>

<template>
  <div class="p-6 space-y-6">
    <!-- Header -->
    <div class="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
      <div class="flex items-center gap-4">
        <button @click="goBack" class="btn-secondary p-2">
          <ArrowLeft class="w-4 h-4" />
        </button>
        <div v-if="declarant">
          <div class="w-14 h-14 rounded-xl bg-primary flex items-center justify-center">
            <Users class="w-8 h-8 text-white" />
          </div>
          <div>
            <h1 class="text-2xl font-bold text-text-primary">{{ declarant.full_name }}</h1>
            <p class="text-text-secondary">{{ declarant.organization_name }}</p>
            <div class="flex flex-wrap items-center gap-3 mt-2 text-sm">
              <span v-if="latestActiveRefNo" class="px-2 py-0.5 rounded text-xs font-mono font-medium bg-green-50 text-primary border border-green-200">
                Ref No: {{ latestActiveRefNo }}
              </span>
              <span v-if="declarant.staff_id" class="px-2 py-0.5 rounded text-xs font-medium bg-gray-100 text-text-secondary">
                Staff ID: {{ declarant.staff_id }}
              </span>
              <span class="px-2 py-0.5 rounded text-xs font-medium bg-blue-50 text-blue-700">
                {{ declarant.rank || '—' }} / {{ declarant.grade_level || '—' }}
              </span>
              <span :class="['status-pill', getStatusClass(declarant.status)]">
                {{ formatStatusLabel(declarant.status) }}
              </span>
            </div>
          </div>
        </div>
      </div>
      <div v-if="declarant && (canManage || canVerify)" class="flex items-center gap-2">
        <button v-if="canManage" @click="openReceiveModal" class="btn-primary flex items-center gap-2">
          <Plus class="w-4 h-4" />
          Receive Declaration
        </button>
        <button
          v-if="canVerify"
          @click="openVerifyModal"
          class="btn-secondary flex items-center gap-2"
          title="Record 4-Year Verification"
        >
          <UserCheck class="w-4 h-4" />
          Record Verification
        </button>
      </div>
    </div>

    <!-- Profile Info -->
    <div v-if="declarant" class="grid grid-cols-1 md:grid-cols-3 gap-4">
      <div class="card p-4">
        <p class="text-xs font-medium text-text-secondary uppercase tracking-wider">Contact</p>
        <div class="mt-2 space-y-1 text-sm">
          <p class="flex items-center gap-2 text-text-primary">
            <span class="w-5 text-center"><span class="text-text-secondary">📞</span></span>
            {{ declarant.phone || 'Not provided' }}
          </p>
          <p class="flex items-center gap-2 text-text-secondary">
            <span class="w-5 text-center"><span class="text-text-secondary">✉️</span></span>
            {{ declarant.email || 'Not provided' }}
          </p>
        </div>
      </div>

      <div class="card p-4">
        <p class="text-xs font-medium text-text-secondary uppercase tracking-wider">Service Details</p>
        <div class="mt-2 space-y-1 text-sm">
          <p class="flex items-center gap-2 text-text-primary">
            <span class="w-5 text-center"><Calendar class="w-4 h-4 text-text-secondary" /></span>
            Assumed: {{ formatDate(declarant.date_of_assumption) }}
          </p>
          <p class="flex items-center gap-2 text-text-secondary">
            <span class="w-5 text-center"><Clock class="w-4 h-4" /></span>
            Due: {{ formatDate(declarant.date_due_for_declaration) }}
          </p>
          <p class="flex items-center gap-2 text-text-secondary">
            <span class="w-5 text-center"><span class="text-text-secondary">📅</span></span>
            Cycle: {{ declarant.declaration_cycle_year || '—' }}
          </p>
        </div>
      </div>

      <div class="card p-4">
        <p class="text-xs font-medium text-text-secondary uppercase tracking-wider">Department</p>
        <p class="text-text-primary mt-2 text-sm">{{ declarant.department || 'Not specified' }}</p>
      </div>
    </div>

    <div v-if="declarant && declarant.remarks" class="card p-4">
      <p class="text-xs font-medium text-text-secondary uppercase tracking-wider">Remarks</p>
      <p class="text-sm text-text-primary mt-1.5 whitespace-pre-line">{{ declarant.remarks }}</p>
    </div>

    <!-- Declaration History -->
    <div v-if="declarant" class="card">
      <div class="p-4 border-b border-border flex items-center justify-between">
        <h2 class="text-lg font-semibold text-text-primary">Declaration History ({{ declarations.length }})</h2>
      </div>
      <div class="overflow-x-auto">
        <table class="table">
          <thead>
            <tr>
              <th>Reference No</th>
              <th>Type</th>
              <th>Date Submitted</th>
              <th>Date Sworn to Court</th>
              <th>Received By</th>
              <th>Verification</th>
              <th>Next Due</th>
              <th class="w-28">Actions</th>
            </tr>
          </thead>
          <tbody>
            <template v-if="isLoading">
              <tr v-for="i in 3" :key="i" class="animate-pulse">
                <td colspan="8"><div class="h-12 bg-gray-100" /></td>
              </tr>
            </template>
            <template v-else-if="declarations.length === 0">
              <tr>
                <td colspan="8" class="px-4 py-8 text-center text-text-secondary">
                  <FileText class="w-12 h-12 mx-auto text-gray-300 mb-2" />
                  <p>No declarations yet</p>
                </td>
              </tr>
            </template>
            <template v-else>
              <tr v-for="decl in declarations" :key="decl.id" :class="decl.is_void ? 'opacity-70 bg-red-50/40' : ''">
              <td>
                <div class="font-mono text-sm" :class="decl.is_void ? 'line-through text-text-secondary' : 'text-primary'">
                  {{ decl.reference_no || decl.slip_number }}
                </div>
                <div v-if="decl.is_void" class="mt-1 flex flex-wrap items-center gap-1.5">
                  <span class="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-red-100 text-red-700">Void</span>
                  <span class="text-xs text-red-700">{{ decl.void_reason }}</span>
                </div>
              </td>
              <td>{{ formatDeclarationType(decl.declaration_type) }}</td>
              <td>{{ formatDate(decl.date_submitted) }}</td>
              <td>{{ formatDate(decl.date_sworn_to_court) }}</td>
              <td>{{ decl.received_by_name }}</td>
              <td>
                <span v-if="decl.is_void" class="status-pill bg-red-100 text-red-700">Void</span>
                <span v-else :class="['status-pill', getVerificationStatusClass(decl.verification_status)]">
                  {{ formatStatusLabel(decl.verification_status) }}
                </span>
              </td>
              <td>{{ decl.is_void ? '—' : formatDate(decl.next_due_date) }}</td>
              <td>
                <div class="flex items-center gap-1">
                  <button
                    v-if="!decl.is_void"
                    class="btn-ghost p-1.5 text-primary hover:bg-green-50"
                    @click="reprintSlip(decl)"
                    title="Reprint Slip"
                  >
                    <Eye class="w-4 h-4" />
                  </button>
                  <button
                    v-if="canManage && !decl.is_void"
                    class="btn-ghost p-1.5 text-text-secondary hover:text-blue-600"
                    @click="openEditDeclModal(decl)"
                    title="Edit Declaration Details"
                  >
                    <Edit class="w-4 h-4" />
                  </button>
                  <button
                    v-if="canVoid && !decl.is_void"
                    class="btn-ghost p-1.5 text-text-secondary hover:text-red-600"
                    @click="openVoidModal(decl)"
                    title="Void Declaration"
                  >
                    <Ban class="w-4 h-4" />
                  </button>
                </div>
              </td>
            </tr>
            </template>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Verification History -->
    <div v-if="declarant" class="card">
      <div class="p-4 border-b border-border flex items-center justify-between">
        <h2 class="text-lg font-semibold text-text-primary">Verification History ({{ verifications.length }})</h2>
        <button
          v-if="canVerify"
          @click="openVerifyModal"
          class="btn-secondary text-sm flex items-center gap-1.5"
        >
          <UserCheck class="w-4 h-4" />
          Record Verification
        </button>
      </div>
      <div class="overflow-x-auto">
        <table class="table">
          <thead>
            <tr>
              <th>Verified Date</th>
              <th>Verified By</th>
              <th>Result</th>
              <th>Next Due</th>
              <th>Notes</th>
            </tr>
          </thead>
          <tbody>
            <template v-if="verifications.length === 0">
              <tr>
                <td colspan="5" class="px-4 py-8 text-center text-text-secondary">
                  <UserCheck class="w-12 h-12 mx-auto text-gray-300 mb-2" />
                  <p>No verifications recorded</p>
                </td>
              </tr>
            </template>
            <template v-else>
              <tr v-for="ver in verifications" :key="ver.id">
                <td>{{ formatDate(ver.verified_date) }}</td>
                <td>{{ ver.verified_by_name }}</td>
                <td>
                  <span class="status-pill"
                    :class="ver.result === 'verified' ? 'bg-status-verified-bg text-status-verified-text' :
                      ver.result === 'queried' ? 'bg-status-queried-bg text-status-queried-text' :
                      'bg-status-cleared-bg text-status-cleared-text'">
                    {{ formatStatusLabel(ver.result) }}
                  </span>
                </td>
                <td>{{ formatDate(ver.next_due_date) }}</td>
                <td>{{ ver.notes || '—' }}</td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Receive Declaration Modal -->
    <Modal v-model="showReceiveModal" title="Receive Declaration" size="lg">
      <form @submit.prevent="handleReceiveDeclaration" id="receive-form" class="space-y-4">
        <div v-if="declarant" class="p-3 bg-green-50 border border-green-200 rounded-lg">
          <p class="text-sm font-medium text-green-800">{{ declarant.full_name }}</p>
          <p class="text-xs text-green-700">{{ declarant.organization_name }} · {{ declarant.staff_id || 'No Staff ID' }}</p>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label class="label-field">Declaration Type *</label>
            <select v-model="receiveForm.declaration_type" class="input-field" required>
              <option value="entry">Entry (New Officer)</option>
              <option value="periodic">Periodic (4-Year Cycle)</option>
              <option value="exit">Exit (Leaving Service)</option>
            </select>
          </div>
          <div>
            <label class="label-field">Form Serial Number</label>
            <input v-model="receiveForm.form_serial_number" type="text" class="input-field" placeholder="Optional: from physical form" />
          </div>
          <div>
            <label class="label-field">Date Issued</label>
            <input v-model="receiveForm.date_issued" type="date" class="input-field" />
          </div>
          <div>
            <label class="label-field">Date Submitted *</label>
            <input v-model="receiveForm.date_submitted" type="date" class="input-field" required />
          </div>
          <div>
            <label class="label-field">Date Sworn to Court</label>
            <input v-model="receiveForm.date_sworn_to_court" type="date" class="input-field" />
            <p class="text-xs text-text-secondary mt-1">Date the declaration was sworn before a High Court / Commissioner for Oaths</p>
          </div>
          <div>
            <label class="label-field">Copies *</label>
            <input v-model.number="receiveForm.copies" type="number" class="input-field" min="1" max="10" required />
            <p class="text-xs text-text-secondary mt-1">Number of copies (1-10). Words printed: One (1) to Ten (10).</p>
          </div>
        </div>

        <div>
          <label class="label-field">Notes</label>
          <textarea v-model="receiveForm.notes" rows="3" class="input-field" placeholder="Any additional notes" />
        </div>

        <!-- Duplicate Declaration Guard Banner -->
        <div v-if="duplicateError" class="p-3.5 bg-red-50 border border-red-200 rounded-lg space-y-3 text-sm">
          <div class="flex items-start gap-2 text-red-800">
            <AlertTriangle class="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
            <span>{{ duplicateError }}</span>
          </div>

          <div v-if="authStore.isDirector" class="pt-2 border-t border-red-200 space-y-2">
            <label class="flex items-center gap-2 text-red-900 font-medium cursor-pointer">
              <input type="checkbox" v-model="overrideDuplicate" class="w-4 h-4 rounded border-red-300 text-primary" />
              Director Override (allow duplicate &amp; log reason to Audit Trail)
            </label>
            <div v-if="overrideDuplicate">
              <label class="label-field text-red-900">Override Reason *</label>
              <textarea
                v-model="overrideReason"
                rows="2"
                class="input-field"
                placeholder="Explain why a duplicate declaration is being accepted..."
                required
              />
            </div>
          </div>
        </div>
      </form>

      <template #footer>
        <button type="button" @click="showReceiveModal = false" :disabled="isReceiving" class="btn-secondary">Cancel</button>
        <button type="submit" form="receive-form" :disabled="isReceiving" class="btn-primary">
          <Plus class="w-4 h-4 mr-1" />
          {{ isReceiving ? 'Submitting...' : (overrideDuplicate ? 'Override & Generate Slip' : 'Submit & Generate Slip') }}
        </button>
      </template>
    </Modal>

    <!-- Edit Declaration Modal -->
    <Modal v-model="showEditDeclModal" title="Edit Declaration Details" size="md">
      <div v-if="editingDecl" class="space-y-4">
        <div class="p-3 bg-gray-50 border border-border rounded-lg text-sm">
          <p class="font-mono font-medium text-primary">{{ editingDecl.reference_no || editingDecl.slip_number }}</p>
          <p class="text-xs text-text-secondary mt-0.5">Submitted: {{ formatDate(editingDecl.date_submitted) }}</p>
        </div>
        <div>
          <label class="label-field">Date Sworn to Court</label>
          <input v-model="editDeclForm.date_sworn_to_court" type="date" class="input-field" />
        </div>
        <div>
          <label class="label-field">Notes</label>
          <textarea v-model="editDeclForm.notes" rows="3" class="input-field" placeholder="Declaration notes..." />
        </div>
      </div>
      <template #footer>
        <button type="button" @click="showEditDeclModal = false" :disabled="isSavingDeclEdit" class="btn-secondary">Cancel</button>
        <button type="button" @click="handleSaveDeclEdit" :disabled="isSavingDeclEdit" class="btn-primary">
          {{ isSavingDeclEdit ? 'Saving...' : 'Save Changes' }}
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
            placeholder="e.g. Duplicate entry created during testing / wrong declarant..."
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
    <!-- Record Verification Modal -->
    <Modal v-model="showVerifyModal" title="Record Verification" size="md">
      <div v-if="declarant" class="space-y-4">
        <div class="bg-gray-50 p-3.5 rounded-lg text-sm space-y-0.5">
          <p class="font-semibold text-text-primary">{{ declarant.full_name }}</p>
          <p class="text-text-secondary">{{ declarant.organization_name }}</p>
          <p class="text-text-secondary">
            Current Status: <span class="font-medium text-text-primary">{{ formatStatusLabel(declarant.status) }}</span>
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
          <label class="label-field">Notes</label>
          <textarea v-model="verifyForm.notes" rows="3" class="input-field" placeholder="Verification findings or remarks..." />
        </div>

        <p class="text-xs text-text-secondary">
          Verified Date: <strong>{{ formatDate(db.todayISO()) }}</strong> ·
          Next Verification Date: <strong>{{ formatDate(db.addYears(db.todayISO(), 4)) }}</strong>
        </p>
      </div>
      <template #footer>
        <button type="button" @click="showVerifyModal = false" :disabled="isVerifying" class="btn-secondary">Cancel</button>
        <button type="button" @click="handleRecordVerification" :disabled="isVerifying" class="btn-primary flex items-center gap-1.5">
          <UserCheck class="w-4 h-4" />
          {{ isVerifying ? 'Saving...' : 'Save Verification' }}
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