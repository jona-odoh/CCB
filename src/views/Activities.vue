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
  ChevronDown,
  ChevronUp,
  XCircle,
  Activity,
  GraduationCap,
  Handshake,
  Search as SearchIcon,
  Briefcase,
} from 'lucide-vue-next';
import { useSettingsStore } from '@/stores/settings';

const router = useRouter();
const authStore = useAuthStore();
const settingsStore = useSettingsStore();
const licenseStore = useLicenseStore();
const canManage = computed(() => (authStore.isAdmin || authStore.isDirector || authStore.isVerification) && !licenseStore.isReadOnly);

const isLoading = ref(false);
const searchQuery = ref('');
const typeFilter = ref('');
const statusFilter = ref('');
const dateFromFilter = ref('');
const dateToFilter = ref('');
const organizations = ref([]);
const activities = ref([]);

const showAddModal = ref(false);
const showEditModal = ref(false);
const editingActivity = ref(null);
const showDeleteConfirm = ref(false);
const activityToDelete = ref(null);

const formData = ref({
  title: '',
  type: 'meeting',
  date: '',
  location: '',
  organization_id: '',
  description: '',
  attendees_count: 0,
  outcome: '',
  status: 'planned',
});

const activityTypes = [
  { value: 'training', label: 'Training', icon: GraduationCap },
  { value: 'meeting', label: 'Meeting', icon: Users },
  { value: 'sensitization', label: 'Sensitization', icon: Handshake },
  { value: 'inspection', label: 'Inspection', icon: SearchIcon },
  { value: 'workshop', label: 'Workshop', icon: Briefcase },
  { value: 'conference', label: 'Conference', icon: Activity },
  { value: 'other', label: 'Other', icon: Calendar },
];

const statuses = [
  { value: 'planned', label: 'Planned' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
];

const columns = [
  { key: 'date', label: 'Date', sortable: true },
  { key: 'title', label: 'Title', sortable: true },
  { key: 'type', label: 'Type', sortable: true },
  { key: 'location', label: 'Location', sortable: false },
  { key: 'organization_name', label: 'Organization', sortable: true },
  { key: 'status', label: 'Status', sortable: true },
  { key: 'attendees_count', label: 'Attendees', sortable: true },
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

    // Load activities
    let sql = `
      SELECT
        a.*,
        o.name as organization_name
      FROM activities a
      LEFT JOIN organizations o ON o.id = a.organization_id
      WHERE 1=1
    `;
    const params = [];

    if (searchQuery.value) {
      sql += ` AND (a.title LIKE ? OR a.location LIKE ? OR a.description LIKE ? OR a.outcome LIKE ?)`;
      params.push(`%${searchQuery.value}%`, `%${searchQuery.value}%`, `%${searchQuery.value}%`, `%${searchQuery.value}%`);
    }
    if (typeFilter.value) {
      sql += ` AND a.type = ?`;
      params.push(typeFilter.value);
    }
    if (statusFilter.value) {
      sql += ` AND a.status = ?`;
      params.push(statusFilter.value);
    }
    if (dateFromFilter.value) {
      sql += ` AND a.date >= ?`;
      params.push(dateFromFilter.value);
    }
    if (dateToFilter.value) {
      sql += ` AND a.date <= ?`;
      params.push(dateToFilter.value);
    }

    sql += ` ORDER BY a.date DESC, a.created_at DESC`;

    const rows = await db.select(sql, params);
    activities.value = rows;
  } catch (error) {
    console.error('Failed to load activities:', error);
  } finally {
    isLoading.value = false;
  }
}

function openAddModal() {
  resetForm();
  formData.value.date = new Date().toISOString().slice(0, 10);
  formData.value.status = 'planned';
  showAddModal.value = true;
}

function openEditModal(activity) {
  editingActivity.value = activity;
  formData.value = { ...activity };
  showEditModal.value = true;
}

function resetForm() {
  formData.value = {
    title: '',
    type: 'meeting',
    date: '',
    location: '',
    organization_id: '',
    description: '',
    attendees_count: 0,
    outcome: '',
    status: 'planned',
  };
  editingActivity.value = null;
}

async function handleSubmit() {
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const isEdit = !!editingActivity.value;

  try {
    if (isEdit) {
      await db.execute(
        `UPDATE activities SET
          title = ?, type = ?, date = ?, location = ?, organization_id = ?,
          description = ?, attendees_count = ?, outcome = ?, status = ?, updated_at = ?
        WHERE id = ?`,
        [
          formData.value.title,
          formData.value.type,
          formData.value.date,
          formData.value.location,
          formData.value.organization_id || null,
          formData.value.description,
          formData.value.attendees_count,
          formData.value.outcome,
          formData.value.status,
          now,
          editingActivity.value.id,
        ]
      );
      await audit.update('activity', editingActivity.value.id, formData.value);
    } else {
      const id = globalThis.crypto.randomUUID();
      await db.execute(
        `INSERT INTO activities (
          id, title, type, date, location, organization_id,
          description, attendees_count, outcome, status,
          created_by_user_id, created_by_name, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          formData.value.title,
          formData.value.type,
          formData.value.date,
          formData.value.location,
          formData.value.organization_id || null,
          formData.value.description,
          formData.value.attendees_count,
          formData.value.outcome,
          formData.value.status,
          authStore.userId,
          authStore.user?.full_name || 'System',
          now,
          now,
        ]
      );
      await audit.create('activity', id, formData.value);
    }

    showAddModal.value = false;
    showEditModal.value = false;
    resetForm();
    await loadData();
  } catch (error) {
    console.error('Failed to save activity:', error);
    toast.error('Failed to save activity: ' + String(error?.message || error));
  }
}

function confirmDelete(activityId) {
  activityToDelete.value = activityId;
  showDeleteConfirm.value = true;
}

async function handleDelete() {
  if (!activityToDelete.value) return;

  try {
    const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
    await db.execute(
      `UPDATE activities SET deleted_at = ?, updated_at = ? WHERE id = ?`,
      [now, now, activityToDelete.value]
    );
    await audit.delete('activity', activityToDelete.value);
    showDeleteConfirm.value = false;
    activityToDelete.value = null;
    await loadData();
  } catch (error) {
    console.error('Failed to delete activity:', error);
    toast.error('Failed to delete activity: ' + String(error?.message || error));
  }
}

function exportActivities() {
  if (activities.value.length === 0) {
    toast.warning('No activities to export');
    return;
  }

  const data = activities.value.map(a => ({
    'Date': a.date || '',
    'Title': a.title || '',
    'Type': formatTypeLabel(a.type),
    'Location': a.location || '',
    'Organization': a.organization_name || '',
    'Status': formatStatusLabel(a.status),
    'Attendees': a.attendees_count || 0,
    'Description': a.description || '',
    'Outcome': a.outcome || '',
    'Created By': a.created_by_name || '',
    'Created At': a.created_at || '',
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(data);
  XLSX.utils.book_append_sheet(wb, ws, 'Activities');
  XLSX.writeFile(wb, `Activities_Export_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

function printActivitiesList() {
  if (activities.value.length === 0) {
    toast.warning('No activities to print');
    return;
  }

  const printWindow = window.open('', '_blank', 'width=1200,height=800');
  if (!printWindow) {
    toast.error('Please allow popups to print');
    return;
  }

  const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
  const typeIcons = {
    training: '🎓',
    meeting: '👥',
    sensitization: '📢',
    inspection: '🔍',
    workshop: '🛠️',
    conference: '📋',
    other: '📅',
  };

  let html = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Activities List - CCB State Office</title>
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
        <p>Activities List - ${today}</p>
      </div>
  `;

  html += `
    <table>
      <thead>
        <tr>
          <th>S/N</th>
          <th>Date</th>
          <th>Title</th>
          <th>Type</th>
          <th>Location</th>
          <th>Organization</th>
          <th>Status</th>
          <th>Attendees</th>
          <th>Description</th>
          <th>Outcome</th>
        </tr>
      </thead>
      <tbody>
  `;

  activities.value.forEach((a, i) => {
    const icon = typeIcons[a.type] || '📅';
    html += `
      <tr>
        <td>${i + 1}</td>
        <td>${a.date ? new Date(a.date + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}</td>
        <td>${a.title || '—'}</td>
        <td>${icon} ${formatTypeLabel(a.type)}</td>
        <td>${a.location || '—'}</td>
        <td>${a.organization_name || '—'}</td>
        <td><span class="status-${a.status}">${formatStatusLabel(a.status)}</span></td>
        <td>${a.attendees_count || 0}</td>
        <td>${a.description || '—'}</td>
        <td>${a.outcome || '—'}</td>
      </tr>
    `;
  });

  html += `
      </tbody>
    </table>
  `;

  html += `
      <div class="footer">
        <p>Total Activities: ${activities.value.length}</p>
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

function getTypeIcon(type) {
  const typeMap = {
    training: GraduationCap,
    meeting: Users,
    sensitization: Handshake,
    inspection: SearchIcon,
    workshop: Briefcase,
    conference: Activity,
    other: Calendar,
  };
  return typeMap[type] || Calendar;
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
        <h1 class="text-2xl font-bold text-text-primary">Activities</h1>
        <p class="text-text-secondary mt-1">Manage CCB events, trainings, meetings, and activities</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button @click="exportActivities" class="btn-secondary flex items-center gap-2">
          <Download class="w-4 h-4" />
          Export to Excel
        </button>
        <button @click="printActivitiesList" class="btn-secondary flex items-center gap-2">
          <FileSpreadsheet class="w-4 h-4" />
          Print List
        </button>
        <button v-if="canManage" @click="openAddModal" class="btn-primary flex items-center gap-2">
          <Plus class="w-4 h-4" />
          Add Activity
        </button>
      </div>
    </div>

    <!-- Summary Stats -->
    <div class="grid grid-cols-1 sm:grid-cols-4 gap-4">
      <div class="card p-4">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Total Activities</p>
            <p class="text-3xl font-bold text-text-primary mt-1">{{ activities.length }}</p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-blue-100 flex items-center justify-center">
            <Activity class="w-6 h-6 text-blue-600" />
          </div>
        </div>
      </div>
      <div class="card p-4">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Planned</p>
            <p class="text-3xl font-bold text-blue-600 mt-1">
              {{ activities.filter(a => a.status === 'planned').length }}
            </p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-blue-100 flex items-center justify-center">
            <Calendar class="w-6 h-6 text-blue-600" />
          </div>
        </div>
      </div>
      <div class="card p-4">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">In Progress</p>
            <p class="text-3xl font-bold text-amber-600 mt-1">
              {{ activities.filter(a => a.status === 'in_progress').length }}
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
            <p class="text-sm font-medium text-text-secondary">Completed</p>
            <p class="text-3xl font-bold text-green-600 mt-1">
              {{ activities.filter(a => a.status === 'completed').length }}
            </p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-green-100 flex items-center justify-center">
            <CheckCircle2 class="w-6 h-6 text-green-600" />
          </div>
        </div>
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
            placeholder="Title, location..."
            class="input-field pl-10"
          />
        </div>
        <select v-model="typeFilter" @change="loadData" class="input-field w-40">
          <option value="">All Types</option>
          <option v-for="t in activityTypes" :key="t.value" :value="t.value">{{ t.label }}</option>
        </select>
        <select v-model="statusFilter" @change="loadData" class="input-field w-36">
          <option value="">All Status</option>
          <option v-for="s in statuses" :key="s.value" :value="s.value">{{ s.label }}</option>
        </select>
        <input v-model="dateFromFilter" @change="loadData" type="date" class="input-field w-36" placeholder="From" />
        <input v-model="dateToFilter" @change="loadData" type="date" class="input-field w-36" placeholder="To" />
      </div>
    </div>

    <!-- Table -->
    <div class="card">
      <DataTable
        :columns="columns"
        :data="activities"
        :loading="isLoading"
        :empty-message="'No activities found'"
        :empty-icon="Activity"
        :row-key="'id'"
        :hoverable="true"
        :striped="true"
      >
        <template #date="{ row }">
          <span>{{ formatDate(row.date) }}</span>
        </template>
        <template #type="{ row }">
          <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-gray-100 text-text-secondary">
            <component :is="getTypeIcon(row.type)" class="w-3 h-3" />
            {{ formatTypeLabel(row.type) }}
          </span>
        </template>
        <template #location="{ row }">
          <span class="text-sm">{{ row.location || '—' }}</span>
        </template>
        <template #organization_name="{ row }">
          <span class="hidden sm:inline">{{ row.organization_name || '—' }}</span>
        </template>
        <template #status="{ row }">
          <span :class="['status-pill', getStatusClass(row.status)]">{{ formatStatusLabel(row.status) }}</span>
        </template>
        <template #attendees_count="{ row }">
          <span class="font-medium">{{ row.attendees_count || 0 }}</span>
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

    <!-- Add/Edit Modal -->
    <Modal v-model="showAddModal" title="Add Activity" size="lg">
      <form @submit.prevent="handleSubmit" id="activity-add-form" class="space-y-4">
        <div>
          <label class="label-field">Title *</label>
          <input v-model="formData.title" type="text" class="input-field" required placeholder="e.g. CCB Staff Training on Asset Declaration" />
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label class="label-field">Type *</label>
            <select v-model="formData.type" class="input-field" required>
              <option v-for="t in activityTypes" :key="t.value" :value="t.value">{{ t.label }}</option>
            </select>
          </div>
          <div>
            <label class="label-field">Date *</label>
            <input v-model="formData.date" type="date" class="input-field" required />
          </div>
          <div>
            <label class="label-field">Status *</label>
            <select v-model="formData.status" class="input-field" required>
              <option v-for="s in statuses" :key="s.value" :value="s.value">{{ s.label }}</option>
            </select>
          </div>
          <div>
            <label class="label-field">Location</label>
            <input v-model="formData.location" type="text" class="input-field" placeholder="Venue, city, etc." />
          </div>
        </div>

        <div>
          <label class="label-field">Organization (Optional)</label>
          <select v-model="formData.organization_id" class="input-field">
            <option value="">No specific organization</option>
            <option v-for="o in organizations" :key="o.id" :value="o.id">{{ o.name }}</option>
          </select>
        </div>

        <div>
          <label class="label-field">Description</label>
          <textarea v-model="formData.description" rows="3" class="input-field" placeholder="Activity description, agenda, objectives" />
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label class="label-field">Attendees Count</label>
            <input v-model.number="formData.attendees_count" type="number" class="input-field" min="0" />
          </div>
        </div>

        <div>
          <label class="label-field">Outcome</label>
          <textarea v-model="formData.outcome" rows="3" class="input-field" placeholder="Outcome, results, key takeaways" />
        </div>
      </form>

      <template #footer>
        <button type="button" @click="showAddModal = false" class="btn-secondary">Cancel</button>
        <button type="submit" form="activity-add-form" class="btn-primary">
          <Plus class="w-4 h-4 mr-1" />
          Save Activity
        </button>
      </template>
    </Modal>

    <Modal v-model="showEditModal" title="Edit Activity" size="lg">
      <form @submit.prevent="handleSubmit" id="activity-edit-form" class="space-y-4">
        <div>
          <label class="label-field">Title *</label>
          <input v-model="formData.title" type="text" class="input-field" required />
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label class="label-field">Type *</label>
            <select v-model="formData.type" class="input-field" required>
              <option v-for="t in activityTypes" :key="t.value" :value="t.value">{{ t.label }}</option>
            </select>
          </div>
          <div>
            <label class="label-field">Date *</label>
            <input v-model="formData.date" type="date" class="input-field" required />
          </div>
          <div>
            <label class="label-field">Status *</label>
            <select v-model="formData.status" class="input-field" required>
              <option v-for="s in statuses" :key="s.value" :value="s.value">{{ s.label }}</option>
            </select>
          </div>
          <div>
            <label class="label-field">Location</label>
            <input v-model="formData.location" type="text" class="input-field" />
          </div>
        </div>

        <div>
          <label class="label-field">Organization (Optional)</label>
          <select v-model="formData.organization_id" class="input-field">
            <option value="">No specific organization</option>
            <option v-for="o in organizations" :key="o.id" :value="o.id">{{ o.name }}</option>
          </select>
        </div>

        <div>
          <label class="label-field">Description</label>
          <textarea v-model="formData.description" rows="3" class="input-field" />
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label class="label-field">Attendees Count</label>
            <input v-model.number="formData.attendees_count" type="number" class="input-field" min="0" />
          </div>
        </div>

        <div>
          <label class="label-field">Outcome</label>
          <textarea v-model="formData.outcome" rows="3" class="input-field" />
        </div>
      </form>

      <template #footer>
        <button type="button" @click="showEditModal = false" class="btn-secondary">Cancel</button>
        <button type="submit" form="activity-edit-form" class="btn-primary">
          <Edit class="w-4 h-4 mr-1" />
          Update Activity
        </button>
      </template>
    </Modal>

    <!-- Delete Confirm Modal -->
    <Modal v-model="showDeleteConfirm" title="Delete Activity" size="sm">
      <p class="text-text-secondary">Are you sure you want to delete this activity record?</p>
      <template #footer>
        <button @click="showDeleteConfirm = false" class="btn-secondary">Cancel</button>
        <button @click="handleDelete" class="btn-danger">Delete</button>
      </template>
    </Modal>
  </div>
</template>

<script>
import { CheckCircle2, Clock, Calendar, Users, Activity } from 'lucide-vue-next';
</script>