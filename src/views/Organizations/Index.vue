<script setup>
import { ref, onMounted, computed } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { db } from '@/services/db';
import { audit } from '@/services/audit';
import * as XLSX from 'xlsx';
import DataTable from '@/components/DataTable.vue';
import Modal from '@/components/Modal.vue';
import {
  Building2,
  Plus,
  Search,
  Filter,
  Eye,
  Edit,
  Trash2,
  Users,
  Building,
  MapPin,
  Phone,
  Mail,
  ChevronDown,
  Download,
  FileSpreadsheet,
} from 'lucide-vue-next';
import { useSettingsStore } from '@/stores/settings';
import { previewReference } from '@/services/slip';

const router = useRouter();
const authStore = useAuthStore();
const settingsStore = useSettingsStore();
const canManage = computed(() => authStore.isAdmin || authStore.isDirector);

const isLoading = ref(false);
const searchQuery = ref('');
const typeFilter = ref('');
const levelFilter = ref('');
const lgaFilter = ref('');
const categoryFilter = ref('');
const organizations = ref([]);
const showAddModal = ref(false);
const showEditModal = ref(false);
const editingOrg = ref(null);
const showDeleteConfirm = ref(false);
const orgToDelete = ref(null);

const formData = ref({
  name: '',
  short_name: '',
  type: 'Ministry',
  level: 'State',
  lga: '',
  address: '',
  head_name: '',
  head_phone: '',
  desk_officer_name: '',
  desk_officer_phone: '',
  desk_officer_email: '',
  staff_strength: 0,
  notes: '',
  category: '',
  code: '',
});

const orgTypes = ['Ministry', 'Agency', 'Parastatal', 'LGA', 'School', 'Judiciary', 'Legislature', 'Other'];
const orgLevels = ['Federal', 'State', 'LGA'];

const categories = ['LGPO', 'SPO', 'FPO'];
const availableLgas = computed(() => {
  const lgas = new Set();
  organizations.value.forEach(o => {
    if (o.lga) lgas.add(o.lga);
  });
  return Array.from(lgas).sort();
});

const columns = [
  { key: 'name', label: 'Name', sortable: true },
  { key: 'type', label: 'Type', sortable: true },
  { key: 'level', label: 'Level', sortable: true },
  { key: 'category', label: 'Category', sortable: true },
  { key: 'code', label: 'Code', sortable: true },
  { key: 'desk_officer_name', label: 'Desk Officer', sortable: true },
  { key: 'desk_officer_phone', label: 'Phone', sortable: false },
  { key: 'declarants_count', label: 'Declarants', sortable: true },
  { key: 'submitted_pct', label: 'Submitted %', sortable: true },
  { key: 'actions', label: 'Actions', sortable: false },
];

const previewRef = computed(async () => {
  if (!formData.value.category || !formData.value.code) return '';
  return await previewReference(formData.value.category, formData.value.code, formData.value.lga);
});

async function loadOrganizations() {
  isLoading.value = true;
  try {
    let sql = `
      SELECT
        o.*,
        COUNT(d.id) as declarants_count,
        SUM(CASE WHEN d.status = 'submitted' THEN 1 ELSE 0 END) as submitted_count,
        CASE WHEN COUNT(d.id) > 0
          THEN ROUND(SUM(CASE WHEN d.status = 'submitted' THEN 1 ELSE 0 END) * 100.0 / COUNT(d.id), 1)
          ELSE 0 END as submitted_pct
      FROM organizations o
      LEFT JOIN declarants d ON d.organization_id = o.id AND d.deleted_at IS NULL
      WHERE o.deleted_at IS NULL
    `;
    const params = [];

    if (searchQuery.value) {
      sql += ` AND (o.name LIKE ? OR o.short_name LIKE ?)`;
      params.push(`%${searchQuery.value}%`, `%${searchQuery.value}%`);
    }
    if (typeFilter.value) {
      sql += ` AND o.type = ?`;
      params.push(typeFilter.value);
    }
    if (levelFilter.value) {
      sql += ` AND o.level = ?`;
      params.push(levelFilter.value);
    }
    if (categoryFilter.value) {
      sql += ` AND o.category = ?`;
      params.push(categoryFilter.value);
    }
    if (lgaFilter.value) {
      sql += ` AND o.lga = ?`;
      params.push(lgaFilter.value);
    }

    sql += ` GROUP BY o.id ORDER BY o.name`;

    const rows = await db.select(sql, params);
    organizations.value = rows;
  } catch (error) {
    console.error('Failed to load organizations:', error);
  } finally {
    isLoading.value = false;
  }
}

function exportOrganizations() {
  if (organizations.value.length === 0) {
    alert('No organizations to export');
    return;
  }

  const data = organizations.value.map(o => ({
    'Name': o.name,
    'Short Name': o.short_name || '',
    'Type': o.type,
    'Level': o.level,
    'Category': o.category || '',
    'Code': o.code || '',
    'LGA': o.lga || '',
    'Address': o.address || '',
    'Head Name': o.head_name || '',
    'Head Phone': o.head_phone || '',
    'Desk Officer': o.desk_officer_name || '',
    'Desk Officer Phone': o.desk_officer_phone || '',
    'Desk Officer Email': o.desk_officer_email || '',
    'Staff Strength': o.staff_strength || 0,
    'Declarants': o.declarants_count || 0,
    'Submitted %': o.submitted_pct || 0,
    'Notes': o.notes || '',
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(data);
  XLSX.utils.book_append_sheet(wb, ws, 'Organizations');
  XLSX.writeFile(wb, `Organizations_Export_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

function openAddModal() {
  resetForm();
  showAddModal.value = true;
}

function openEditModal(org) {
  editingOrg.value = org;
  formData.value = { ...org };
  showEditModal.value = true;
}

function resetForm() {
  formData.value = {
    name: '',
    short_name: '',
    type: 'Ministry',
    level: 'State',
    lga: '',
    address: '',
    head_name: '',
    head_phone: '',
    desk_officer_name: '',
    desk_officer_phone: '',
    desk_officer_email: '',
    staff_strength: 0,
    notes: '',
    category: '',
    code: '',
  };
  editingOrg.value = null;
}

async function handleSubmit() {
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const isEdit = !!editingOrg.value;

  try {
    if (isEdit) {
      await db.execute(
        `UPDATE organizations SET
          name = ?, short_name = ?, type = ?, level = ?, lga = ?, address = ?,
          head_name = ?, head_phone = ?, desk_officer_name = ?, desk_officer_phone = ?,
          desk_officer_email = ?, staff_strength = ?, notes = ?, category = ?, code = ?, updated_at = ?
        WHERE id = ?`,
        [
          formData.value.name,
          formData.value.short_name,
          formData.value.type,
          formData.value.level,
          formData.value.lga,
          formData.value.address,
          formData.value.head_name,
          formData.value.head_phone,
          formData.value.desk_officer_name,
          formData.value.desk_officer_phone,
          formData.value.desk_officer_email,
          formData.value.staff_strength,
          formData.value.notes,
          formData.value.category,
          formData.value.code,
          now,
          editingOrg.value.id,
        ]
      );
      await audit.update('organization', editingOrg.value.id, formData.value);
    } else {
      const id = globalThis.crypto.randomUUID();
      await db.execute(
        `INSERT INTO organizations (
          id, name, short_name, type, level, lga, address,
          head_name, head_phone, desk_officer_name, desk_officer_phone,
          desk_officer_email, staff_strength, notes, category, code, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          formData.value.name,
          formData.value.short_name,
          formData.value.type,
          formData.value.level,
          formData.value.lga,
          formData.value.address,
          formData.value.head_name,
          formData.value.head_phone,
          formData.value.desk_officer_name,
          formData.value.desk_officer_phone,
          formData.value.desk_officer_email,
          formData.value.staff_strength,
          formData.value.notes,
          formData.value.category,
          formData.value.code,
          now,
          now,
        ]
      );
      await audit.create('organization', id, formData.value);
    }

    showAddModal.value = false;
    showEditModal.value = false;
    resetForm();
    await loadOrganizations();
  } catch (error) {
    console.error('Failed to save organization:', error);
    alert('Failed to save organization. Please try again.');
  }
}

function confirmDelete(orgId) {
  orgToDelete.value = orgId;
  showDeleteConfirm.value = true;
}

async function handleDelete() {
  if (!orgToDelete.value) return;

  try {
    const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
    await db.execute(
      `UPDATE organizations SET deleted_at = ?, updated_at = ? WHERE id = ?`,
      [now, now, orgToDelete.value]
    );
    await audit.delete('organization', orgToDelete.value);
    showDeleteConfirm.value = false;
    orgToDelete.value = null;
    await loadOrganizations();
  } catch (error) {
    console.error('Failed to delete organization:', error);
    alert('Failed to delete organization.');
  }
}

function viewOrganization(orgId) {
  router.push(`/organizations/${orgId}`);
}

function getStatusPillClass(pct) {
  if (pct >= 80) return 'bg-status-submitted-bg text-status-submitted-text';
  if (pct >= 50) return 'bg-status-overdue-bg text-status-overdue-text';
  return 'bg-status-not_submitted-bg text-status-not_submitted-text';
}

onMounted(() => {
  loadOrganizations();
});
</script>

<template>
  <div class="p-6 space-y-6">
    <!-- Header -->
    <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold text-text-primary">Organizations (MDAs)</h1>
        <p class="text-text-secondary mt-1">Manage Ministries, Departments, and Agencies</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button @click="exportOrganizations" class="btn-secondary flex items-center gap-2">
          <Download class="w-4 h-4" />
          Export to Excel
        </button>
        <button
          v-if="canManage"
          @click="openAddModal"
          class="btn-primary flex items-center gap-2"
        >
          <Plus class="w-4 h-4" />
          Add Organization
        </button>
      </div>
    </div>

    <!-- Filters -->
    <div class="card p-4">
      <div class="flex flex-col sm:flex-row gap-4">
        <div class="relative flex-1">
          <Search class="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-text-secondary" />
          <input
            v-model="searchQuery"
            @keyup.enter="loadOrganizations"
            type="text"
            placeholder="Search by name, short name..."
            class="input-field pl-10"
          />
        </div>
        <select v-model="typeFilter" @change="loadOrganizations" class="input-field w-40">
          <option value="">All Types</option>
          <option v-for="t in orgTypes" :key="t" :value="t">{{ t }}</option>
        </select>
        <select v-model="categoryFilter" @change="loadOrganizations" class="input-field w-40">
          <option value="">All Categories</option>
          <option v-for="c in categories" :key="c" :value="c">{{ c }}</option>
        </select>
        <select v-model="lgaFilter" @change="loadOrganizations" class="input-field w-40">
          <option value="">All LGAs</option>
          <option v-for="lga in availableLgas" :key="lga" :value="lga">{{ lga }}</option>
        </select>
      </div>
    </div>

    <!-- Table -->
    <div class="card">
      <DataTable
        :columns="columns"
        :data="organizations"
        :loading="isLoading"
        :empty-message="'No organizations found'"
        :empty-icon="Building2"
        :row-key="'id'"
        :hoverable="true"
        :striped="true"
      >
        <template #actions="{ row }">
          <div class="flex items-center gap-1">
            <button
              @click="viewOrganization(row.id)"
              class="btn-ghost p-1.5 text-text-secondary hover:text-primary"
              title="View"
            >
              <Eye class="w-4 h-4" />
            </button>
            <button
              v-if="canManage"
              @click="openEditModal(row)"
              class="btn-ghost p-1.5 text-text-secondary hover:text-blue-600"
              title="Edit"
            >
              <Edit class="w-4 h-4" />
            </button>
            <button
              v-if="canManage"
              @click="confirmDelete(row.id)"
              class="btn-ghost p-1.5 text-text-secondary hover:text-red-600"
              title="Delete"
            >
              <Trash2 class="w-4 h-4" />
            </button>
          </div>
        </template>
        <template #type="{ row }">
          <span class="px-2 py-0.5 rounded text-xs font-medium bg-gray-100 text-text-secondary">{{ row.type }}</span>
        </template>
        <template #level="{ row }">
          <span class="px-2 py-0.5 rounded text-xs font-medium bg-blue-50 text-blue-700">{{ row.level }}</span>
        </template>
        <template #desk_officer_name="{ row }">
          <span>{{ row.desk_officer_name || '—' }}</span>
        </template>
        <template #desk_officer_phone="{ row }">
          <span>{{ row.desk_officer_phone || '—' }}</span>
        </template>
        <template #declarants_count="{ row }">
          <span class="font-medium">{{ row.declarants_count || 0 }}</span>
        </template>
        <template #submitted_pct="{ row }">
          <span :class="['status-pill', getStatusPillClass(row.submitted_pct)]">{{ row.submitted_pct }}%</span>
        </template>
      </DataTable>
    </div>

    <!-- Add/Edit Modal -->
    <Modal v-model="showAddModal" title="Add Organization" size="lg">
      <form @submit.prevent="handleSubmit" id="org-add-form" class="space-y-4">
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label class="label-field">Name *</label>
            <input v-model="formData.name" type="text" class="input-field" required placeholder="e.g. Ministry of Health" />
          </div>
          <div>
            <label class="label-field">Short Name</label>
            <input v-model="formData.short_name" type="text" class="input-field" placeholder="e.g. MoH" />
          </div>
          <div>
            <label class="label-field">Type *</label>
            <select v-model="formData.type" class="input-field" required>
              <option v-for="t in orgTypes" :key="t" :value="t">{{ t }}</option>
            </select>
          </div>
          <div>
            <label class="label-field">Level *</label>
            <select v-model="formData.level" class="input-field" required>
              <option v-for="l in orgLevels" :key="l" :value="l">{{ l }}</option>
            </select>
          </div>
          <div>
            <label class="label-field">Category *</label>
            <select v-model="formData.category" class="input-field" required>
              <option value="">Select Category</option>
              <option v-for="c in categories" :key="c" :value="c">{{ c }}</option>
            </select>
          </div>
          <div>
            <label class="label-field">Code *</label>
            <input
              v-model="formData.code"
              type="text"
              class="input-field"
              required
              placeholder="e.g. MOH, LAFIA, FMC"
              @input="formData.code = formData.code.toUpperCase().replace(/[\s\/]/g, '')"
            />
            <p class="text-xs text-text-secondary mt-1">Auto-uppercase, no spaces/slashes. For LGPO: use LGA name (e.g. LAFIA). For SPO/FPO: use MDA code (e.g. MOH).</p>
          </div>
          <div class="md:col-span-2">
            <label class="label-field">Reference Preview</label>
            <div class="input-field bg-gray-50 font-mono text-sm" v-if="formData.category && formData.code">
              {{ previewRef }}
            </div>
            <div class="input-field bg-gray-50 text-sm text-text-secondary" v-else>
              Select category and enter code to preview reference format
            </div>
          </div>
          <div v-if="formData.category === 'LGPO'">
            <label class="label-field">LGA *</label>
            <input v-model="formData.lga" type="text" class="input-field" required placeholder="Local Government Area (e.g. LAFIA)" />
            <p class="text-xs text-text-secondary mt-1">Required for LGPO category. Used as org_code in reference.</p>
          </div>
          <div v-else>
            <label class="label-field">LGA</label>
            <input v-model="formData.lga" type="text" class="input-field" placeholder="Local Government Area (optional)" />
          </div>
          <div class="md:col-span-2">
            <label class="label-field">Address</label>
            <textarea v-model="formData.address" rows="2" class="input-field" placeholder="Physical address" />
          </div>
        </div>

        <div class="border-t border-border pt-4">
          <h4 class="font-medium text-text-primary mb-3">Leadership & Desk Officer</h4>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label class="label-field">Head Name</label>
              <input v-model="formData.head_name" type="text" class="input-field" placeholder="Head of Organization" />
            </div>
            <div>
              <label class="label-field">Head Phone</label>
              <input v-model="formData.head_phone" type="tel" class="input-field" placeholder="+234..." />
            </div>
            <div>
              <label class="label-field">Desk Officer Name</label>
              <input v-model="formData.desk_officer_name" type="text" class="input-field" placeholder="Asset Declaration Desk Officer" />
            </div>
            <div>
              <label class="label-field">Desk Officer Phone</label>
              <input v-model="formData.desk_officer_phone" type="tel" class="input-field" placeholder="+234..." />
            </div>
            <div>
              <label class="label-field">Desk Officer Email</label>
              <input v-model="formData.desk_officer_email" type="email" class="input-field" placeholder="desk.officer@mda.gov.ng" />
            </div>
            <div>
              <label class="label-field">Staff Strength</label>
              <input v-model.number="formData.staff_strength" type="number" class="input-field" min="0" placeholder="0" />
            </div>
          </div>
        </div>

        <div>
          <label class="label-field">Notes</label>
          <textarea v-model="formData.notes" rows="3" class="input-field" placeholder="Additional notes" />
        </div>
      </form>

      <template #footer>
        <button type="button" @click="showAddModal = false" class="btn-secondary">Cancel</button>
        <button type="submit" form="org-add-form" class="btn-primary">
          <Plus class="w-4 h-4 mr-1" />
          Save Organization
        </button>
      </template>
    </Modal>

    <Modal v-model="showEditModal" title="Edit Organization" size="lg">
      <form @submit.prevent="handleSubmit" id="org-edit-form" class="space-y-4">
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label class="label-field">Name *</label>
            <input v-model="formData.name" type="text" class="input-field" required />
          </div>
          <div>
            <label class="label-field">Short Name</label>
            <input v-model="formData.short_name" type="text" class="input-field" />
          </div>
          <div>
            <label class="label-field">Type *</label>
            <select v-model="formData.type" class="input-field" required>
              <option v-for="t in orgTypes" :key="t" :value="t">{{ t }}</option>
            </select>
          </div>
          <div>
            <label class="label-field">Level *</label>
            <select v-model="formData.level" class="input-field" required>
              <option v-for="l in orgLevels" :key="l" :value="l">{{ l }}</option>
            </select>
          </div>
          <div>
            <label class="label-field">LGA</label>
            <input v-model="formData.lga" type="text" class="input-field" />
          </div>
          <div class="md:col-span-2">
            <label class="label-field">Address</label>
            <textarea v-model="formData.address" rows="2" class="input-field" />
          </div>
        </div>

        <div class="border-t border-border pt-4">
          <h4 class="font-medium text-text-primary mb-3">Leadership & Desk Officer</h4>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label class="label-field">Head Name</label>
              <input v-model="formData.head_name" type="text" class="input-field" />
            </div>
            <div>
              <label class="label-field">Head Phone</label>
              <input v-model="formData.head_phone" type="tel" class="input-field" />
            </div>
            <div>
              <label class="label-field">Desk Officer Name</label>
              <input v-model="formData.desk_officer_name" type="text" class="input-field" />
            </div>
            <div>
              <label class="label-field">Desk Officer Phone</label>
              <input v-model="formData.desk_officer_phone" type="tel" class="input-field" />
            </div>
            <div>
              <label class="label-field">Desk Officer Email</label>
              <input v-model="formData.desk_officer_email" type="email" class="input-field" />
            </div>
            <div>
              <label class="label-field">Staff Strength</label>
              <input v-model.number="formData.staff_strength" type="number" class="input-field" min="0" />
            </div>
          </div>
        </div>

        <div>
          <label class="label-field">Notes</label>
          <textarea v-model="formData.notes" rows="3" class="input-field" />
        </div>
      </form>

      <template #footer>
        <button type="button" @click="showEditModal = false" class="btn-secondary">Cancel</button>
        <button type="submit" form="org-edit-form" class="btn-primary">
          <Edit class="w-4 h-4 mr-1" />
          Update Organization
        </button>
      </template>
    </Modal>

    <!-- Delete Confirm Modal -->
    <Modal v-model="showDeleteConfirm" title="Delete Organization" size="sm">
      <p class="text-text-secondary">Are you sure you want to delete this organization? This will soft-delete it and all its declarants will remain but won't be associated with an active MDA.</p>
      <template #footer>
        <button @click="showDeleteConfirm = false" class="btn-secondary">Cancel</button>
        <button @click="handleDelete" class="btn-danger">Delete</button>
      </template>
    </Modal>
  </div>
</template>