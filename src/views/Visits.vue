<script setup>
import { ref, onMounted, computed } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { useLicenseStore } from '@/stores/license';
import { db } from '@/services/db';
import { audit } from '@/services/audit';
import { toast } from '@/composables/useToast';
import { formatStatusLabel, formatTypeLabel } from '@/utils/labels';
import * as XLSX from 'xlsx';
import DataTable from '@/components/DataTable.vue';
import Modal from '@/components/Modal.vue';
import {
  Building2,
  Plus,
  Search,
  Filter,
  Download,
  FileSpreadsheet,
  Eye,
  Edit,
  Trash2,
  Calendar,
  Clock,
  MapPin,
  Users,
  CheckCircle2,
  XCircle,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  MapPin as MapPinIcon,
} from 'lucide-vue-next';
import { useSettingsStore } from '@/stores/settings';

const router = useRouter();
const authStore = useAuthStore();
const settingsStore = useSettingsStore();
const licenseStore = useLicenseStore();
const canManage = computed(() => (authStore.isAdmin || authStore.isDirector || authStore.isVerification) && !licenseStore.isReadOnly);

const isLoading = ref(false);
const searchQuery = ref('');
const orgFilter = ref('');
const statusFilter = ref('');
const purposeFilter = ref('');
const dateFromFilter = ref('');
const dateToFilter = ref('');
const organizations = ref([]);
const visits = ref([]);
const upcomingVisits = ref([]);
const overdueVisits = ref([]);
const completedVisits = ref([]);
const activeTab = ref('all'); // all, upcoming, overdue, completed, history

const showAddModal = ref(false);
const showEditModal = ref(false);
const editingVisit = ref(null);
const showDeleteConfirm = ref(false);
const visitToDelete = ref(null);

const formData = ref({
  organization_id: '',
  visit_date: '',
  team_members: [],
  purpose: 'verification',
  status: 'planned',
  outcome: '',
  findings: '',
  verified_count: 0,
  defaulted_count: 0,
  follow_up_date: '',
  notes: '',
});

const purposes = [
  { value: 'verification', label: 'Verification' },
  { value: 'sensitization', label: 'Sensitization' },
  { value: 'investigation', label: 'Investigation' },
  { value: 'follow_up', label: 'Follow-up' },
];

const statuses = [
  { value: 'planned', label: 'Planned' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
];

const columns = [
  { key: 'visit_date', label: 'Date', sortable: true },
  { key: 'organization_name', label: 'Organization', sortable: true },
  { key: 'purpose', label: 'Purpose', sortable: true },
  { key: 'status', label: 'Status', sortable: true },
  { key: 'team_members_display', label: 'Team', sortable: false },
  { key: 'verified_count', label: 'Verified', sortable: true },
  { key: 'defaulted_count', label: 'Defaulted', sortable: true },
  { key: 'follow_up_date', label: 'Follow-up', sortable: true },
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

    // Load visits
    let sql = `
      SELECT
        v.*,
        o.name as organization_name
      FROM visits v
      JOIN organizations o ON o.id = v.organization_id
      WHERE o.deleted_at IS NULL
    `;
    const params = [];

    if (searchQuery.value) {
      sql += ` AND (o.name LIKE ? OR v.purpose LIKE ? OR v.team_members LIKE ? OR v.notes LIKE ?)`;
      params.push(`%${searchQuery.value}%`, `%${searchQuery.value}%`, `%${searchQuery.value}%`, `%${searchQuery.value}%`);
    }
    if (orgFilter.value) {
      sql += ` AND v.organization_id = ?`;
      params.push(orgFilter.value);
    }
    if (statusFilter.value) {
      sql += ` AND v.status = ?`;
      params.push(statusFilter.value);
    }
    if (purposeFilter.value) {
      sql += ` AND v.purpose = ?`;
      params.push(purposeFilter.value);
    }
    if (dateFromFilter.value) {
      sql += ` AND v.visit_date >= ?`;
      params.push(dateFromFilter.value);
    }
    if (dateToFilter.value) {
      sql += ` AND v.visit_date <= ?`;
      params.push(dateToFilter.value);
    }

    sql += ` ORDER BY v.visit_date DESC, v.created_at DESC`;

    const rows = await db.select(sql, params);

    // Parse team_members JSON and add computed fields
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    visits.value = rows.map(v => ({
      ...v,
      team_members: v.team_members ? JSON.parse(v.team_members) : [],
      team_members_display: v.team_members ? JSON.parse(v.team_members).join(', ') : '',
    }));

    // Categorize visits
    const now = new Date();
    now.setHours(0, 0, 0, 0);

    upcomingVisits.value = visits.value.filter(v => {
      const visitDate = v.visit_date ? new Date(v.visit_date + 'T00:00:00') : null;
      return visitDate && visitDate >= now && ['planned', 'in_progress'].includes(v.status);
    });

    overdueVisits.value = visits.value.filter(v => {
      const visitDate = v.visit_date ? new Date(v.visit_date + 'T00:00:00') : null;
      return visitDate && visitDate < now && ['planned', 'in_progress'].includes(v.status);
    });

    completedVisits.value = visits.value.filter(v => v.status === 'completed');

  } catch (error) {
    console.error('Failed to load visits:', error);
  } finally {
    isLoading.value = false;
  }
}

function getCurrentVisits() {
  switch (activeTab.value) {
    case 'upcoming': return upcomingVisits.value;
    case 'overdue': return overdueVisits.value;
    case 'completed': return completedVisits.value;
    default: return visits.value;
  }
}

function openAddModal() {
  resetForm();
  formData.value.visit_date = db.todayISO();
  formData.value.status = 'planned';
  showAddModal.value = true;
}

function openEditModal(visit) {
  editingVisit.value = visit;
  formData.value = {
    organization_id: visit.organization_id,
    visit_date: visit.visit_date,
    team_members: visit.team_members || [],
    purpose: visit.purpose,
    status: visit.status,
    outcome: visit.outcome || '',
    findings: visit.findings || '',
    verified_count: visit.verified_count || 0,
    defaulted_count: visit.defaulted_count || 0,
    follow_up_date: visit.follow_up_date || '',
    notes: visit.notes || '',
  };
  showEditModal.value = true;
}

function resetForm() {
  formData.value = {
    organization_id: '',
    visit_date: '',
    team_members: [],
    purpose: 'verification',
    status: 'planned',
    outcome: '',
    findings: '',
    verified_count: 0,
    defaulted_count: 0,
    follow_up_date: '',
    notes: '',
  };
  editingVisit.value = null;
}

function addTeamMember() {
  formData.value.team_members.push('');
}

function removeTeamMember(index) {
  formData.value.team_members.splice(index, 1);
}

async function handleSubmit() {
  const now = db.nowISO();
  const isEdit = !!editingVisit.value;

  try {
    const teamMembersJson = JSON.stringify(formData.value.team_members.filter(m => m.trim()));

    if (isEdit) {
      await db.execute(
        `UPDATE visits SET
          organization_id = ?, visit_date = ?, team_members = ?, purpose = ?, status = ?,
          outcome = ?, findings = ?, verified_count = ?, defaulted_count = ?,
          follow_up_date = ?, notes = ?, updated_at = ?
        WHERE id = ?`,
        [
          formData.value.organization_id,
          formData.value.visit_date,
          teamMembersJson,
          formData.value.purpose,
          formData.value.status,
          formData.value.outcome,
          formData.value.findings,
          formData.value.verified_count,
          formData.value.defaulted_count,
          formData.value.follow_up_date,
          formData.value.notes,
          now,
          editingVisit.value.id,
        ]
      );
      await audit.update('visit', editingVisit.value.id, formData.value);
    } else {
      const id = globalThis.crypto.randomUUID();
      await db.execute(
        `INSERT INTO visits (
          id, organization_id, visit_date, team_members, purpose, status,
          outcome, findings, verified_count, defaulted_count, follow_up_date,
          notes, created_by_user_id, created_by_name, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          formData.value.organization_id,
          formData.value.visit_date,
          teamMembersJson,
          formData.value.purpose,
          formData.value.status,
          formData.value.outcome,
          formData.value.findings,
          formData.value.verified_count,
          formData.value.defaulted_count,
          formData.value.follow_up_date,
          formData.value.notes,
          authStore.userId,
          authStore.user?.full_name || 'System',
          now,
          now,
        ]
      );
      await audit.create('visit', id, formData.value);
    }

    showAddModal.value = false;
    showEditModal.value = false;
    resetForm();
    await loadData();
  } catch (error) {
    console.error('Failed to save visit:', error);
    toast.error('Failed to save visit: ' + String(error?.message || error));
  }
}

function confirmDelete(visitId) {
  visitToDelete.value = visitId;
  showDeleteConfirm.value = true;
}

async function handleDelete() {
  if (!visitToDelete.value) return;

  try {
    const now = db.nowISO();
    await db.execute(
      `UPDATE visits SET deleted_at = ?, updated_at = ? WHERE id = ?`,
      [now, now, visitToDelete.value]
    );
    await audit.delete('visit', visitToDelete.value);
    showDeleteConfirm.value = false;
    visitToDelete.value = null;
    await loadData();
  } catch (error) {
    console.error('Failed to delete visit:', error);
    toast.error('Failed to delete visit: ' + String(error?.message || error));
  }
}

function exportVisits() {
  const data = getCurrentVisits();
  if (data.length === 0) {
    toast.warning('No visits to export');
    return;
  }

  const exportData = data.map(v => ({
    'Date': v.visit_date || '',
    'Organization': v.organization_name || '',
    'Purpose': formatTypeLabel(v.purpose),
    'Status': formatStatusLabel(v.status),
    'Team Members': v.team_members_display || '',
    'Outcome': v.outcome || '',
    'Findings': v.findings || '',
    'Verified Count': v.verified_count || 0,
    'Defaulted Count': v.defaulted_count || 0,
    'Follow-up Date': v.follow_up_date || '',
    'Notes': v.notes || '',
    'Created By': v.created_by_name || '',
    'Created At': v.created_at || '',
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(exportData);
  XLSX.utils.book_append_sheet(wb, ws, 'Visits');
  XLSX.writeFile(wb, `Visits_Export_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

function printVisitsList() {
  const data = getCurrentVisits();
  if (data.length === 0) {
    toast.warning('No visits to print');
    return;
  }

  const printWindow = window.open('', '_blank', 'width=1200,height=800');
  if (!printWindow) {
    toast.error('Please allow popups to print');
    return;
  }

  const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
  const tabLabels = {
    all: 'All Visits',
    upcoming: 'Upcoming Visits',
    overdue: 'Overdue Visits',
    completed: 'Completed Visits',
  };

  let html = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Visits List - CCB State Office</title>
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
        .status-planned { background: #dbeafe; color: #1e40af; }
        .status-in_progress { background: #fef3c7; color: #92400e; }
        .status-completed { background: #dcfce7; color: #166534; }
        .status-cancelled { background: #fee2e2; color: #dc2626; }
        .footer { margin-top: 30px; text-align: center; font-size: 9px; color: #666; }
        @media print { .no-print { display: none; } }
      </style>
    </head>
    <body>
      <div class="header">
        <h1>CODE OF CONDUCT BUREAU</h1>
        <p>State Office</p>
        <p>${tabLabels[activeTab.value]} - ${today}</p>
      </div>
  `;

  html += `
    <table>
      <thead>
        <tr>
          <th>S/N</th>
          <th>Date</th>
          <th>Organization</th>
          <th>Purpose</th>
          <th>Status</th>
          <th>Team Members</th>
          <th>Verified</th>
          <th>Defaulted</th>
          <th>Follow-up</th>
          <th>Outcome</th>
        </tr>
      </thead>
      <tbody>
  `;

  data.forEach((v, i) => {
    html += `
      <tr>
        <td>${i + 1}</td>
        <td>${v.visit_date ? new Date(v.visit_date + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}</td>
        <td>${v.organization_name || '—'}</td>
        <td>${formatTypeLabel(v.purpose)}</td>
        <td><span class="status-${v.status}">${formatStatusLabel(v.status)}</span></td>
        <td>${v.team_members_display || '—'}</td>
        <td>${v.verified_count || 0}</td>
        <td>${v.defaulted_count || 0}</td>
        <td>${v.follow_up_date ? new Date(v.follow_up_date + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}</td>
        <td>${v.outcome || '—'}</td>
      </tr>
    `;
  });

  html += `
      </tbody>
    </table>
  `;

  html += `
      <div class="footer">
        <p>Total Visits: ${data.length}</p>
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
    case 'planned': return 'bg-blue-100 text-blue-800';
    case 'in_progress': return 'bg-amber-100 text-amber-800';
    case 'completed': return 'bg-green-100 text-green-800';
    case 'cancelled': return 'bg-red-100 text-red-800';
    default: return 'bg-gray-100 text-gray-600';
  }
}

function getPurposeLabel(purpose) {
  const p = purposes.find(p => p.value === purpose);
  return p ? p.label : purpose;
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
        <h1 class="text-2xl font-bold text-text-primary">Compliance Visits</h1>
        <p class="text-text-secondary mt-1">Schedule and track CCB verification visits to MDAs</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button @click="exportVisits" class="btn-secondary flex items-center gap-2">
          <Download class="w-4 h-4" />
          Export to Excel
        </button>
        <button @click="printVisitsList" class="btn-secondary flex items-center gap-2">
          <FileSpreadsheet class="w-4 h-4" />
          Print List
        </button>
        <button v-if="canManage" @click="openAddModal" class="btn-primary flex items-center gap-2">
          <Plus class="w-4 h-4" />
          Schedule Visit
        </button>
      </div>
    </div>

    <!-- Summary Stats -->
    <div class="grid grid-cols-1 sm:grid-cols-4 gap-4">
      <div class="card p-4">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Total Visits</p>
            <p class="text-3xl font-bold text-text-primary mt-1">{{ visits.length }}</p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-blue-100 flex items-center justify-center">
            <ClipboardList class="w-6 h-6 text-blue-600" />
          </div>
        </div>
      </div>
      <div class="card p-4">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Upcoming</p>
            <p class="text-3xl font-bold text-blue-600 mt-1">{{ upcomingVisits.length }}</p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-blue-100 flex items-center justify-center">
            <Calendar class="w-6 h-6 text-blue-600" />
          </div>
        </div>
      </div>
      <div class="card p-4">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Overdue</p>
            <p class="text-3xl font-bold text-red-600 mt-1">{{ overdueVisits.length }}</p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-red-100 flex items-center justify-center">
            <AlertTriangle class="w-6 h-6 text-red-600" />
          </div>
        </div>
      </div>
      <div class="card p-4">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Completed</p>
            <p class="text-3xl font-bold text-green-600 mt-1">{{ completedVisits.length }}</p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-green-100 flex items-center justify-center">
            <CheckCircle2 class="w-6 h-6 text-green-600" />
          </div>
        </div>
      </div>
    </div>

    <!-- Tab Navigation -->
    <div class="card">
      <div class="border-b border-border">
        <nav class="flex gap-1 p-1" aria-label="Visit tabs">
          <button
            @click="activeTab = 'all'"
            :class="['px-4 py-2 rounded-md text-sm font-medium transition-colors', activeTab === 'all' ? 'bg-primary text-white' : 'text-text-secondary hover:text-text-primary hover:bg-gray-100']"
          >
            All ({{ visits.length }})
          </button>
          <button
            @click="activeTab = 'upcoming'"
            :class="['px-4 py-2 rounded-md text-sm font-medium transition-colors', activeTab === 'upcoming' ? 'bg-blue-100 text-blue-800' : 'text-text-secondary hover:text-text-primary hover:bg-gray-100']"
          >
            <Calendar class="w-4 h-4 inline mr-1" /> Upcoming ({{ upcomingVisits.length }})
          </button>
          <button
            @click="activeTab = 'overdue'"
            :class="['px-4 py-2 rounded-md text-sm font-medium transition-colors', activeTab === 'overdue' ? 'bg-red-100 text-red-800' : 'text-text-secondary hover:text-text-primary hover:bg-gray-100']"
          >
            <Clock class="w-4 h-4 inline mr-1" /> Overdue ({{ overdueVisits.length }})
          </button>
          <button
            @click="activeTab = 'completed'"
            :class="['px-4 py-2 rounded-md text-sm font-medium transition-colors', activeTab === 'completed' ? 'bg-green-100 text-green-800' : 'text-text-secondary hover:text-text-primary hover:bg-gray-100']"
          >
            <CheckCircle2 class="w-4 h-4 inline mr-1" /> Completed ({{ completedVisits.length }})
          </button>
        </nav>
      </div>

      <!-- Filters -->
      <div class="p-4 border-b border-border">
        <div class="flex flex-col sm:flex-row gap-4">
          <div class="relative flex-1 min-w-[200px]">
            <Search class="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-text-secondary" />
            <input
              v-model="searchQuery"
              @keyup.enter="loadData"
              type="text"
              placeholder="Organization, purpose..."
              class="input-field pl-10"
            />
          </div>
          <select v-model="orgFilter" @change="loadData" class="input-field w-56">
            <option value="">All Organizations</option>
            <option v-for="o in organizations" :key="o.id" :value="o.id">{{ o.name }}</option>
          </select>
          <select v-model="statusFilter" @change="loadData" class="input-field w-36">
            <option value="">All Status</option>
            <option v-for="s in statuses" :key="s.value" :value="s.value">{{ s.label }}</option>
          </select>
          <select v-model="purposeFilter" @change="loadData" class="input-field w-36">
            <option value="">All Purposes</option>
            <option v-for="p in purposes" :key="p.value" :value="p.value">{{ p.label }}</option>
          </select>
          <input v-model="dateFromFilter" @change="loadData" type="date" class="input-field w-36" placeholder="From" />
          <input v-model="dateToFilter" @change="loadData" type="date" class="input-field w-36" placeholder="To" />
        </div>
      </div>

      <!-- Table -->
      <div class="p-4">
        <DataTable
          :columns="columns"
          :data="getCurrentVisits()"
          :loading="isLoading"
          :empty-message="'No visits found'"
          :empty-icon="ClipboardList"
          :row-key="'id'"
          :hoverable="true"
          :striped="true"
        >
          <template #visit_date="{ row }">
            <span>{{ formatDate(row.visit_date) }}</span>
          </template>
          <template #organization_name="{ row }">
            <span class="hidden sm:inline">{{ row.organization_name }}</span>
          </template>
          <template #purpose="{ row }">
            <span class="px-2 py-0.5 rounded text-xs font-medium bg-gray-100 text-text-secondary">{{ formatTypeLabel(row.purpose) }}</span>
          </template>
          <template #status="{ row }">
            <span :class="['status-pill', getStatusClass(row.status)]">{{ formatStatusLabel(row.status) }}</span>
          </template>
          <template #team_members_display="{ row }">
            <span class="text-sm">{{ row.team_members_display || '—' }}</span>
          </template>
          <template #verified_count="{ row }">
            <span class="font-medium text-green-600">{{ row.verified_count || 0 }}</span>
          </template>
          <template #defaulted_count="{ row }">
            <span class="font-medium text-red-600">{{ row.defaulted_count || 0 }}</span>
          </template>
          <template #follow_up_date="{ row }">
            <span>{{ formatDate(row.follow_up_date) }}</span>
          </template>
          <template #actions="{ row }">
            <div class="flex items-center gap-1">
              <button
                @click="openEditModal(row)"
                v-if="canManage"
                class="btn-ghost p-1.5 text-text-secondary hover:text-blue-600"
                title="Edit"
              >
                <Edit class="w-4 h-4" />
              </button>
              <button
                @click="confirmDelete(row.id)"
                v-if="canManage"
                class="btn-ghost p-1.5 text-text-secondary hover:text-red-600"
                title="Delete"
              >
                <Trash2 class="w-4 h-4" />
              </button>
            </div>
          </template>
        </DataTable>
      </div>
    </div>

    <!-- Add/Edit Modal -->
    <Modal v-model="showAddModal" title="Schedule Visit" size="lg">
      <form @submit.prevent="handleSubmit" id="visit-add-form" class="space-y-4">
        <div>
          <label class="label-field">Organization *</label>
          <select v-model="formData.organization_id" class="input-field" required>
            <option value="">Select Organization</option>
            <option v-for="o in organizations" :key="o.id" :value="o.id">{{ o.name }}</option>
          </select>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label class="label-field">Visit Date *</label>
            <input v-model="formData.visit_date" type="date" class="input-field" required />
          </div>
          <div>
            <label class="label-field">Purpose *</label>
            <select v-model="formData.purpose" class="input-field" required>
              <option v-for="p in purposes" :key="p.value" :value="p.value">{{ p.label }}</option>
            </select>
          </div>
          <div>
            <label class="label-field">Status *</label>
            <select v-model="formData.status" class="input-field" required>
              <option v-for="s in statuses" :key="s.value" :value="s.value">{{ s.label }}</option>
            </select>
          </div>
          <div>
            <label class="label-field">Follow-up Date</label>
            <input v-model="formData.follow_up_date" type="date" class="input-field" />
          </div>
        </div>

        <div>
          <label class="label-field">Team Members</label>
          <div class="space-y-2">
            <div v-for="(member, index) in formData.team_members" :key="index" class="flex gap-2">
              <input
                v-model="formData.team_members[index]"
                type="text"
                class="input-field flex-1"
                placeholder="Team member name"
              />
              <button type="button" @click="removeTeamMember(index)" class="btn-ghost p-1.5 text-red-600 hover:bg-red-50" title="Remove">
                <XCircle class="w-4 h-4" />
              </button>
            </div>
            <button type="button" @click="addTeamMember" class="btn-ghost text-sm text-primary">
              <Plus class="w-4 h-4 inline mr-1" />
              Add Team Member
            </button>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label class="label-field">Verified Count</label>
            <input v-model.number="formData.verified_count" type="number" class="input-field" min="0" />
          </div>
          <div>
            <label class="label-field">Defaulted Count</label>
            <input v-model.number="formData.defaulted_count" type="number" class="input-field" min="0" />
          </div>
        </div>

        <div>
          <label class="label-field">Outcome</label>
          <textarea v-model="formData.outcome" rows="3" class="input-field" placeholder="Visit outcome summary" />
        </div>

        <div>
          <label class="label-field">Findings</label>
          <textarea v-model="formData.findings" rows="3" class="input-field" placeholder="Key findings, observations, issues identified" />
        </div>

        <div>
          <label class="label-field">Notes</label>
          <textarea v-model="formData.notes" rows="2" class="input-field" placeholder="Additional notes" />
        </div>
      </form>

      <template #footer>
        <button type="button" @click="showAddModal = false" class="btn-secondary">Cancel</button>
        <button type="submit" form="visit-add-form" class="btn-primary">
          <Plus class="w-4 h-4 mr-1" />
          Save Visit
        </button>
      </template>
    </Modal>

    <Modal v-model="showEditModal" title="Edit Visit" size="lg">
      <form @submit.prevent="handleSubmit" id="visit-edit-form" class="space-y-4">
        <div>
          <label class="label-field">Organization *</label>
          <select v-model="formData.organization_id" class="input-field" required>
            <option value="">Select Organization</option>
            <option v-for="o in organizations" :key="o.id" :value="o.id">{{ o.name }}</option>
          </select>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label class="label-field">Visit Date *</label>
            <input v-model="formData.visit_date" type="date" class="input-field" required />
          </div>
          <div>
            <label class="label-field">Purpose *</label>
            <select v-model="formData.purpose" class="input-field" required>
              <option v-for="p in purposes" :key="p.value" :value="p.value">{{ p.label }}</option>
            </select>
          </div>
          <div>
            <label class="label-field">Status *</label>
            <select v-model="formData.status" class="input-field" required>
              <option v-for="s in statuses" :key="s.value" :value="s.value">{{ s.label }}</option>
            </select>
          </div>
          <div>
            <label class="label-field">Follow-up Date</label>
            <input v-model="formData.follow_up_date" type="date" class="input-field" />
          </div>
        </div>

        <div>
          <label class="label-field">Team Members</label>
          <div class="space-y-2">
            <div v-for="(member, index) in formData.team_members" :key="index" class="flex gap-2">
              <input
                v-model="formData.team_members[index]"
                type="text"
                class="input-field flex-1"
                placeholder="Team member name"
              />
              <button type="button" @click="removeTeamMember(index)" class="btn-ghost p-1.5 text-red-600 hover:bg-red-50" title="Remove">
                <XCircle class="w-4 h-4" />
              </button>
            </div>
            <button type="button" @click="addTeamMember" class="btn-ghost text-sm text-primary">
              <Plus class="w-4 h-4 inline mr-1" />
              Add Team Member
            </button>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label class="label-field">Verified Count</label>
            <input v-model.number="formData.verified_count" type="number" class="input-field" min="0" />
          </div>
          <div>
            <label class="label-field">Defaulted Count</label>
            <input v-model.number="formData.defaulted_count" type="number" class="input-field" min="0" />
          </div>
        </div>

        <div>
          <label class="label-field">Outcome</label>
          <textarea v-model="formData.outcome" rows="3" class="input-field" />
        </div>

        <div>
          <label class="label-field">Findings</label>
          <textarea v-model="formData.findings" rows="3" class="input-field" />
        </div>

        <div>
          <label class="label-field">Notes</label>
          <textarea v-model="formData.notes" rows="2" class="input-field" />
        </div>
      </form>

      <template #footer>
        <button type="button" @click="showEditModal = false" class="btn-secondary">Cancel</button>
        <button type="submit" form="visit-edit-form" class="btn-primary">
          <Edit class="w-4 h-4 mr-1" />
          Update Visit
        </button>
      </template>
    </Modal>

    <!-- Delete Confirm Modal -->
    <Modal v-model="showDeleteConfirm" title="Delete Visit" size="sm">
      <p class="text-text-secondary">Are you sure you want to delete this visit record?</p>
      <template #footer>
        <button @click="showDeleteConfirm = false" class="btn-secondary">Cancel</button>
        <button @click="handleDelete" class="btn-danger">Delete</button>
      </template>
    </Modal>
  </div>
</template>

<script>
import { AlertTriangle, Calendar, CheckCircle2, Clock, Building2 } from 'lucide-vue-next';
</script>