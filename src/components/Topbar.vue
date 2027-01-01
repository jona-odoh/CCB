<script setup>
import { ref, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { useSettingsStore } from '@/stores/settings';
import { Search, Bell, User, Shield, ChevronDown, Key, AlertCircle, CheckCircle } from 'lucide-vue-next';
import { getLicenseState } from '@/services/license';

const icons = {
  AlertCircle,
  CheckCircle,
  Shield,
};

const router = useRouter();
const authStore = useAuthStore();
const settingsStore = useSettingsStore();

const showUserMenu = ref(false);
const searchQuery = ref('');
const licenseState = ref(null);

async function loadLicenseState() {
  licenseState.value = await getLicenseState();
}

onMounted(() => {
  loadLicenseState();
});

const handleSearch = () => {
  if (searchQuery.value.trim()) {
    router.push({ path: '/declarants', query: { search: searchQuery.value.trim() } });
    searchQuery.value = '';
  }
};

const handleGlobalSearch = () => {
  if (searchQuery.value.trim()) {
    router.push({ path: '/declarants', query: { search: searchQuery.value.trim() } });
    searchQuery.value = '';
  }
};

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
</script>

<template>
  <header class="fixed top-0 right-0 h-16 bg-card border-b border-border z-30 flex items-center justify-between px-6" :style="{ left: '260px' }">
    <!-- Search -->
    <div class="relative w-full max-w-md hidden md:block">
      <Search class="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-text-secondary" />
      <input
        v-model="searchQuery"
        @keyup.enter="handleSearch"
        type="text"
        placeholder="Search declarants by name, staff ID, phone..."
        class="input-field pl-10 w-full"
      />
    </div>

    <!-- Right Side -->
    <div class="flex items-center gap-4">
      <!-- License Badge -->
      <button
        @click="() => router.push('/license')"
        class="hidden sm:flex items-center gap-2 px-3 py-1 rounded-full border cursor-pointer transition-colors hover:opacity-80"
        :class="getBadgeClass(licenseState?.type)"
        title="Click to view license details"
      >
        <component :is="getBadgeIcon(licenseState?.type)" class="w-3.5 h-3.5" />
        <span class="text-xs font-medium">{{ licenseState?.label || 'Loading...' }}</span>
      </button>

      <!-- Notifications -->
      <button class="relative p-2 rounded-lg hover:bg-gray-100 transition-colors">
        <Bell class="w-5 h-5 text-text-secondary" />
        <span class="absolute top-1 right-1 w-2 h-2 bg-red-500 rounded-full" />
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
          <a
            href="#"
            class="flex items-center gap-2 px-4 py-2 text-sm text-text-primary hover:bg-gray-50"
          >
            <User class="w-4 h-4" />
            Profile
          </a>
          <a
            href="#"
            class="flex items-center gap-2 px-4 py-2 text-sm text-text-primary hover:bg-gray-50"
          >
            <Shield class="w-4 h-4" />
            Change Password
          </a>
          <router-link
            to="/license"
            @click="showUserMenu = false"
            class="flex items-center gap-2 px-4 py-2 text-sm text-text-primary hover:bg-gray-50"
            v-if="authStore.userRole === 'director' || authStore.userRole === 'admin'"
          >
            <Key class="w-4 h-4" />
            License
          </router-link>
          <hr class="my-2 border-border" />
          <button
            @click="authStore.logout(); router.push('/login')"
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

<style scoped>
/* Click outside to close dropdown */
</style>