<script setup lang="ts">
import { ref, computed } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { useSettingsStore } from '@/stores/settings';
import { Search, Bell, User, Shield, ChevronDown } from 'lucide-vue-next';

const router = useRouter();
const authStore = useAuthStore();
const settingsStore = useSettingsStore();

const showUserMenu = ref(false);
const searchQuery = ref('');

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
      <div class="hidden sm:flex items-center gap-2 px-3 py-1 rounded-full bg-amber-50 border border-amber-200">
        <Shield class="w-4 h-4 text-amber-600" />
        <span class="text-xs font-medium text-amber-700">Trial License</span>
      </div>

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