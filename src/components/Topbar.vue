<script setup>
import { ref, computed, onMounted, onUnmounted, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { useLicenseStore } from '@/stores/license';
import { db } from '@/services/db';
import {
  Search,
  User,
  Shield,
  ChevronDown,
  Key,
  AlertCircle,
  CheckCircle,
  Building2,
  Users,
  FileText,
  X,
} from 'lucide-vue-next';

const router = useRouter();
const authStore = useAuthStore();
const licenseStore = useLicenseStore();

const showUserMenu = ref(false);
const searchQuery = ref('');
const searchResults = ref({ declarants: [], declarations: [], organizations: [] });
const showSearchDropdown = ref(false);
const isSearching = ref(false);
const searchContainerRef = ref(null);
let searchTimer = null;

const licenseState = computed(() => licenseStore.state);
const hasAnyResults = computed(
  () =>
    searchResults.value.declarants.length > 0 ||
    searchResults.value.declarations.length > 0 ||
    searchResults.value.organizations.length > 0
);

watch(searchQuery, (val) => {
  if (searchTimer) clearTimeout(searchTimer);
  const q = val.trim();
  if (q.length < 2) {
    searchResults.value = { declarants: [], declarations: [], organizations: [] };
    showSearchDropdown.value = false;
    return;
  }
  searchTimer = setTimeout(() => runGlobalSearch(q), 220);
});

async function runGlobalSearch(q) {
  isSearching.value = true;
  showSearchDropdown.value = true;
  const like = `%${q}%`;
  try {
    const [declarants, declarations, organizations] = await Promise.all([
      db.select(
        `SELECT d.id, d.full_name, d.staff_id, o.name as organization_name
         FROM declarants d
         JOIN organizations o ON o.id = d.organization_id
         WHERE d.deleted_at IS NULL AND o.deleted_at IS NULL
           AND (d.full_name LIKE ? OR d.staff_id LIKE ?)
         ORDER BY d.full_name LIMIT 5`,
        [like, like]
      ),
      db.select(
        `SELECT dec.id, COALESCE(dec.reference_no, dec.slip_number) as reference_no, d.full_name as declarant_name, dec.date_submitted
         FROM declarations dec
         JOIN declarants d ON d.id = dec.declarant_id
         WHERE dec.reference_no LIKE ? OR dec.slip_number LIKE ?
         ORDER BY dec.date_submitted DESC LIMIT 5`,
        [like, like]
      ),
      db.select(
        `SELECT id, name, code, category
         FROM organizations
         WHERE deleted_at IS NULL AND (name LIKE ? OR short_name LIKE ? OR code LIKE ?)
         ORDER BY name LIMIT 5`,
        [like, like, like]
      ),
    ]);
    searchResults.value = { declarants, declarations, organizations };
  } catch (err) {
    console.error('Global search failed:', err);
  } finally {
    isSearching.value = false;
  }
}

function handleSearchEnter() {
  if (searchQuery.value.trim()) {
    showSearchDropdown.value = false;
    router.push({ path: '/declarants', query: { search: searchQuery.value.trim() } });
    searchQuery.value = '';
  }
}

function openResult(path) {
  showSearchDropdown.value = false;
  searchQuery.value = '';
  router.push(path);
}

function handleClickOutside(e) {
  if (searchContainerRef.value && !searchContainerRef.value.contains(e.target)) {
    showSearchDropdown.value = false;
  }
}

function getBadgeClass(type) {
  switch (type) {
    case 'trial': return 'bg-amber-50 border-amber-200 text-amber-700';
    case 'licensed': return 'bg-green-50 border-green-200 text-green-700';
    case 'grace': return 'bg-amber-50 border-amber-200 text-amber-700';
    case 'expired': return 'bg-red-50 border-red-200 text-red-700';
    case 'invalid': return 'bg-red-50 border-red-200 text-red-700';
    default: return 'bg-gray-50 border-gray-200 text-gray-700';
  }
}

function getBadgeIcon(type) {
  switch (type) {
    case 'trial': return AlertCircle;
    case 'licensed': return CheckCircle;
    case 'grace': return AlertCircle;
    case 'expired': return Shield;
    case 'invalid': return Shield;
    default: return Shield;
  }
}

function handleLogout() {
  showUserMenu.value = false;
  authStore.logout();
  router.push('/login');
}

onMounted(() => {
  licenseStore.refresh();
  document.addEventListener('click', handleClickOutside);
});

onUnmounted(() => {
  document.removeEventListener('click', handleClickOutside);
});
</script>

<template>
  <header class="fixed top-0 right-0 h-16 bg-card border-b border-border z-30 flex items-center justify-between px-6 no-print" :style="{ left: '260px' }">
    <!-- Global Search -->
    <div ref="searchContainerRef" class="relative w-full max-w-md hidden md:block">
      <Search class="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-text-secondary" />
      <input
        v-model="searchQuery"
        @keyup.enter="handleSearchEnter"
        @focus="searchQuery.trim().length >= 2 && (showSearchDropdown = true)"
        type="text"
        placeholder="Search declarant, staff ID, reference no, organization..."
        class="input-field pl-10 pr-8 w-full"
      />
      <button
        v-if="searchQuery"
        @click="searchQuery = ''; showSearchDropdown = false"
        class="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-secondary hover:text-text-primary"
      >
        <X class="w-4 h-4" />
      </button>

      <!-- Global Search Dropdown -->
      <div
        v-if="showSearchDropdown"
        class="absolute left-0 right-0 mt-1.5 bg-card border border-border rounded-xl shadow-xl z-50 max-h-96 overflow-y-auto"
      >
        <div v-if="isSearching" class="p-4 text-center text-sm text-text-secondary">
          Searching...
        </div>
        <div v-else-if="!hasAnyResults" class="p-4 text-center text-sm text-text-secondary">
          No matching records found for "{{ searchQuery }}"
        </div>
        <div v-else class="divide-y divide-border">
          <!-- Declarants -->
          <div v-if="searchResults.declarants.length" class="p-2">
            <p class="px-2 py-1 text-xs font-semibold uppercase tracking-wider text-text-secondary">Declarants</p>
            <button
              v-for="d in searchResults.declarants"
              :key="d.id"
              @click="openResult(`/declarants/${d.id}`)"
              class="w-full text-left px-2 py-2 rounded-lg hover:bg-gray-50 flex items-center gap-2.5"
            >
              <Users class="w-4 h-4 text-primary flex-shrink-0" />
              <div class="min-w-0 flex-1">
                <p class="text-sm font-medium text-text-primary truncate">{{ d.full_name }}</p>
                <p class="text-xs text-text-secondary truncate">{{ d.staff_id || 'No Staff ID' }} · {{ d.organization_name }}</p>
              </div>
            </button>
          </div>

          <!-- Declarations -->
          <div v-if="searchResults.declarations.length" class="p-2">
            <p class="px-2 py-1 text-xs font-semibold uppercase tracking-wider text-text-secondary">Declarations (Reference No)</p>
            <button
              v-for="dec in searchResults.declarations"
              :key="dec.id"
              @click="openResult({ path: '/declarations', query: { reprint: dec.reference_no } })"
              class="w-full text-left px-2 py-2 rounded-lg hover:bg-gray-50 flex items-center gap-2.5"
            >
              <FileText class="w-4 h-4 text-emerald-600 flex-shrink-0" />
              <div class="min-w-0 flex-1">
                <p class="text-sm font-mono font-medium text-primary truncate">{{ dec.reference_no }}</p>
                <p class="text-xs text-text-secondary truncate">{{ dec.declarant_name }} · {{ dec.date_submitted }}</p>
              </div>
            </button>
          </div>

          <!-- Organizations -->
          <div v-if="searchResults.organizations.length" class="p-2">
            <p class="px-2 py-1 text-xs font-semibold uppercase tracking-wider text-text-secondary">Organizations (MDAs)</p>
            <button
              v-for="org in searchResults.organizations"
              :key="org.id"
              @click="openResult(`/organizations/${org.id}`)"
              class="w-full text-left px-2 py-2 rounded-lg hover:bg-gray-50 flex items-center gap-2.5"
            >
              <Building2 class="w-4 h-4 text-blue-600 flex-shrink-0" />
              <div class="min-w-0 flex-1">
                <p class="text-sm font-medium text-text-primary truncate">{{ org.name }}</p>
                <p class="text-xs text-text-secondary truncate">{{ org.category || '—' }} · {{ org.code || 'No Code' }}</p>
              </div>
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Right Side -->
    <div class="flex items-center gap-4">
      <!-- License Badge -->
      <button
        @click="authStore.isAdmin ? router.push('/license') : null"
        class="hidden sm:flex items-center gap-2 px-3 py-1 rounded-full border transition-colors"
        :class="[getBadgeClass(licenseState?.type), authStore.isAdmin ? 'cursor-pointer hover:opacity-80' : 'cursor-default']"
        :title="authStore.isAdmin ? 'Click to view license details' : 'License status'"
      >
        <component :is="getBadgeIcon(licenseState?.type)" class="w-3.5 h-3.5" />
        <span class="text-xs font-medium">{{ licenseState?.label || 'Loading...' }}</span>
      </button>

      <!-- User Menu -->
      <div class="relative">
        <button
          @click="showUserMenu = !showUserMenu"
          class="flex items-center gap-2 p-1.5 rounded-lg hover:bg-gray-100 transition-colors"
        >
          <div class="w-8 h-8 rounded-full bg-primary flex items-center justify-center">
            <span class="text-white font-medium text-sm">
              {{ authStore.user?.full_name?.charAt(0) || 'U' }}
            </span>
          </div>
          <div class="hidden md:block text-left">
            <p class="text-sm font-medium text-text-primary">{{ authStore.user?.full_name }}</p>
            <p class="text-xs text-text-secondary capitalize">{{ authStore.userRole }}</p>
          </div>
          <ChevronDown class="w-4 h-4 text-text-secondary hidden md:block" />
        </button>

        <!-- Dropdown -->
        <div
          v-if="showUserMenu"
          class="absolute right-0 mt-2 w-48 bg-card border border-border rounded-xl shadow-lg py-2 z-50"
        >
          <div class="px-4 py-2 border-b border-border">
            <p class="text-sm font-medium text-text-primary">{{ authStore.user?.full_name }}</p>
            <p class="text-xs text-text-secondary">{{ authStore.user?.username }}</p>
          </div>
          <router-link
            v-if="authStore.isAdmin"
            to="/settings?tab=security"
            @click="showUserMenu = false"
            class="flex items-center gap-2 px-4 py-2 text-sm text-text-primary hover:bg-gray-50"
          >
            <Shield class="w-4 h-4" />
            Change Password
          </router-link>
          <router-link
            v-if="authStore.isAdmin"
            to="/license"
            @click="showUserMenu = false"
            class="flex items-center gap-2 px-4 py-2 text-sm text-text-primary hover:bg-gray-50"
          >
            <Key class="w-4 h-4" />
            License
          </router-link>
          <hr class="my-2 border-border" />
          <button
            @click="handleLogout"
            class="flex items-center gap-2 w-full px-4 py-2 text-sm text-red-600 hover:bg-red-50"
          >
            <User class="w-4 h-4" />
            Logout
          </button>
        </div>
      </div>
    </div>
  </header>
</template>
