<script setup>
import { ref, onMounted, computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { useLicenseStore } from '@/stores/license';
import { db } from '@/services/db';
import { audit } from '@/services/audit';
import { toast } from '@/composables/useToast';
import { formatStatusLabel } from '@/utils/labels';
import DataTable from '@/components/DataTable.vue';
import Modal from '@/components/Modal.vue';
import router from '@/router';
import {
  Building2,
  Users,
  CheckCircle2,
  AlertTriangle,
  Edit,
  ArrowLeft,
  Plus,
  MapPin,
  Phone,
  Mail,
  Building,
  ChevronDown,
} from 'lucide-vue-next';

const route = useRoute();
const authStore = useAuthStore();
const licenseStore = useLicenseStore();
const canManage = computed(() => (authStore.isAdmin || authStore.isDirector || authStore.isRegistry) && !licenseStore.isReadOnly);

const orgId = route.params.id;
const isLoading = ref(false);
const organization = ref(null);
const declarants = ref([]);
const showEditModal = ref(false);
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
});

const stats = computed(() => {
  if (!organization.value) return { total: 0, submitted: 0, notSubmitted: 0, verified: 0, rate: 0 };
  const total = declarants.value.length;
  const submitted = declarants.value.filter(d => d.status === 'submitted').length;
  const notSubmitted = declarants.value.filter(d => d.status === 'not_submitted').length;
  const verified = declarants.value.filter(d => d.status === 'verified').length;
  return { total, submitted, notSubmitted, verified, rate: total > 0 ? Math.round((submitted / total) * 100) : 0 };
});

async function loadOrganization() {
  isLoading.value = true;
  try {
    const org = await db.selectOne(`SELECT * FROM organizations WHERE id = ? AND deleted_at IS NULL`, [orgId]);
    if (!org) {
      router.push('/organizations');
      return;
    }
    organization.value = org;

    const decls = await db.select(
      `SELECT * FROM declarants WHERE organization_id = ? AND deleted_at IS NULL ORDER BY full_name`,
      [orgId]
    );
    declarants.value = decls;
  } catch (error) {
    console.error('Failed to load organization:', error);
    router.push('/organizations');
  } finally {
    isLoading.value = false;
  }
}

function openEditModal() {
  if (!organization.value) return;
  formData.value = { ...organization.value };
  showEditModal.value = true;
}

async function handleSubmit() {
  if (!organization.value) return;

  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');

  try {
    await db.execute(
      `UPDATE organizations SET
        name = ?, short_name = ?, type = ?, level = ?, lga = ?, address = ?,
        head_name = ?, head_phone = ?, desk_officer_name = ?, desk_officer_phone = ?,
        desk_officer_email = ?, staff_strength = ?, notes = ?, updated_at = ?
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
        now,
        organization.value.id,
      ]
    );
    await audit.update('organization', organization.value.id, formData.value);

    showEditModal.value = false;
    toast.success('Organization updated successfully');
    await loadOrganization();
  } catch (error) {
    console.error('Failed to update organization:', error);
    toast.error('Failed to update organization: ' + String(error?.message || error));
  }
}

function goBack() {
  router.push('/organizations');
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

function formatDate(dateStr) {
  if (!dateStr) return '—';
  return new Date(dateStr + 'T00:00:00').toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

onMounted(() => {
  loadOrganization();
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
        <div v-if="organization">
          <div class="w-14 h-14 rounded-xl bg-primary flex items-center justify-center">
            <Building2 class="w-8 h-8 text-white" />
          </div>
          <div>
            <h1 class="text-2xl font-bold text-text-primary">{{ organization.name }}</h1>
            <p class="text-text-secondary">{{ organization.short_name || 'No short name' }}</p>
            <div class="flex items-center gap-3 mt-2 text-sm">
              <span class="px-2 py-0.5 rounded text-xs font-medium bg-gray-100 text-text-secondary">{{ organization.type }}</span>
              <span class="px-2 py-0.5 rounded text-xs font-medium bg-blue-50 text-blue-700">{{ organization.level }}</span>
              <span v-if="organization.lga" class="px-2 py-0.5 rounded text-xs font-medium bg-amber-50 text-amber-700">{{ organization.lga }}</span>
            </div>
          </div>
        </div>
      </div>
      <div v-if="organization && canManage" class="flex items-center gap-2">
        <button @click="openEditModal" class="btn-secondary flex items-center gap-2">
          <Edit class="w-4 h-4" />
          Edit
        </button>
      </div>
    </div>

    <!-- Stats Cards -->
    <div v-if="organization" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      <div class="card p-5">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Total Declarants</p>
            <p class="text-3xl font-bold text-text-primary mt-1">{{ stats.total }}</p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-blue-100 flex items-center justify-center">
            <Users class="w-6 h-6 text-blue-600" />
          </div>
        </div>
      </div>

      <div class="card p-5">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Submitted</p>
            <p class="text-3xl font-bold text-emerald-600 mt-1">{{ stats.submitted }}</p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-emerald-100 flex items-center justify-center">
            <CheckCircle2 class="w-6 h-6 text-emerald-600" />
          </div>
        </div>
      </div>

      <div class="card p-5">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Not Submitted</p>
            <p class="text-3xl font-bold text-red-600 mt-1">{{ stats.notSubmitted }}</p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-red-100 flex items-center justify-center">
            <AlertTriangle class="w-6 h-6 text-red-600" />
          </div>
        </div>
      </div>

      <div class="card p-5">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium text-text-secondary">Compliance Rate</p>
            <p class="text-3xl font-bold text-primary mt-1">{{ stats.rate }}%</p>
          </div>
          <div class="w-12 h-12 rounded-xl bg-green-100 flex items-center justify-center">
            <Building class="w-6 h-6 text-primary" />
          </div>
        </div>
      </div>
    </div>

    <!-- Organization Details & Declarants -->
    <div v-if="organization" class="grid grid-cols-1 lg:grid-cols-[1fr_2fr] gap-6">
      <!-- Details Card -->
      <div class="card">
        <div class="p-4 border-b border-border">
          <h2 class="text-lg font-semibold text-text-primary">Organization Details</h2>
        </div>
        <div class="p-4 space-y-4">
          <div>
            <p class="text-xs font-medium text-text-secondary uppercase tracking-wider">Address</p>
            <p class="text-text-primary mt-1">{{ organization.address || 'Not provided' }}</p>
          </div>
          <div class="border-t border-border pt-4">
            <p class="text-xs font-medium text-text-secondary uppercase tracking-wider">Head of Organization</p>
            <div class="mt-2 space-y-1 text-sm">
              <p class="flex items-center gap-2 text-text-primary">
                <span class="w-5 text-center"><Building class="w-4 h-4 text-text-secondary" /></span>
                {{ organization.head_name || 'Not provided' }}
              </p>
              <p class="flex items-center gap-2 text-text-secondary">
                <span class="w-5 text-center"><Phone class="w-4 h-4" /></span>
                {{ organization.head_phone || 'Not provided' }}
              </p>
            </div>
          </div>
          <div class="border-t border-border pt-4">
            <p class="text-xs font-medium text-text-secondary uppercase tracking-wider">Desk Officer</p>
            <div class="mt-2 space-y-1 text-sm">
              <p class="flex items-center gap-2 text-text-primary">
                <span class="w-5 text-center"><Users class="w-4 h-4 text-text-secondary" /></span>
                {{ organization.desk_officer_name || 'Not provided' }}
              </p>
              <p class="flex items-center gap-2 text-text-secondary">
                <span class="w-5 text-center"><Phone class="w-4 h-4" /></span>
                {{ organization.desk_officer_phone || 'Not provided' }}
              </p>
              <p class="flex items-center gap-2 text-text-secondary">
                <span class="w-5 text-center"><Mail class="w-4 h-4" /></span>
                {{ organization.desk_officer_email || 'Not provided' }}
              </p>
            </div>
          </div>
          <div v-if="organization.notes" class="border-t border-border pt-4">
            <p class="text-xs font-medium text-text-secondary uppercase tracking-wider">Notes</p>
            <p class="text-text-primary mt-1">{{ organization.notes }}</p>
          </div>
          <div class="border-t border-border pt-4 text-sm text-text-secondary">
            <p>Created: {{ formatDate(organization.created_at) }}</p>
            <p>Updated: {{ formatDate(organization.updated_at) }}</p>
          </div>
        </div>
      </div>

      <!-- Declarants Table -->
      <div class="card">
        <div class="p-4 border-b border-border flex items-center justify-between">
          <h2 class="text-lg font-semibold text-text-primary">Declarants ({{ declarants.length }})</h2>
        </div>
        <div class="overflow-x-auto">
          <table class="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Staff ID</th>
                <th>Rank / GL</th>
                <th>Department</th>
                <th>Phone</th>
                <th>Due Date</th>
                <th>Status</th>
                <th class="w-24">Actions</th>
              </tr>
            </thead>
            <tbody>
              <template v-if="isLoading">
                <tr v-for="i in 3" :key="i" class="animate-pulse">
                  <td colspan="8"><div class="h-12 bg-gray-100" /></td>
                </tr>
              </template>
              <template v-else-if="declarants.length === 0">
                <tr>
                  <td colspan="8" class="px-4 py-8 text-center text-text-secondary">
                    <Users class="w-12 h-12 mx-auto text-gray-300 mb-2" />
                    <p>No declarants in this organization</p>
                  </td>
                </tr>
              </template>
              <template v-else>
                <tr v-for="decl in declarants" :key="decl.id">
                <td class="font-medium">{{ decl.full_name }}</td>
                <td>{{ decl.staff_id || '—' }}</td>
                <td>{{ decl.rank || '—' }} / {{ decl.grade_level || '—' }}</td>
                <td>{{ decl.department || '—' }}</td>
                <td>{{ decl.phone || '—' }}</td>
                <td>{{ formatDate(decl.date_due_for_declaration) }}</td>
                <td>
                  <span :class="['status-pill', getStatusClass(decl.status)]">
                    {{ formatStatusLabel(decl.status) }}
                  </span>
                </td>
                <td>
                  <router-link
                    :to="`/declarants/${decl.id}`"
                    class="btn-ghost p-1.5 text-primary hover:bg-green-50"
                    title="View Declarant"
                  >
                    <ChevronDown class="w-4 h-4" />
                  </router-link>
                </td>
              </tr>
              </template>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- Edit Modal -->
    <Modal v-model="showEditModal" title="Edit Organization" size="lg">
      <form @submit.prevent="handleSubmit" id="org-view-edit-form" class="space-y-4">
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
              <option value="Ministry">Ministry</option>
              <option value="Agency">Agency</option>
              <option value="Parastatal">Parastatal</option>
              <option value="LGA">LGA</option>
              <option value="School">School</option>
              <option value="Judiciary">Judiciary</option>
              <option value="Legislature">Legislature</option>
              <option value="Other">Other</option>
            </select>
          </div>
          <div>
            <label class="label-field">Level *</label>
            <select v-model="formData.level" class="input-field" required>
              <option value="Federal">Federal</option>
              <option value="State">State</option>
              <option value="LGA">LGA</option>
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
        <button type="submit" form="org-view-edit-form" class="btn-primary">
          <Edit class="w-4 h-4 mr-1" />
          Update Organization
        </button>
      </template>
    </Modal>
  </div>
</template>