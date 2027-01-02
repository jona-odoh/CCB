<script setup>
import { ref, computed } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { useSettingsStore } from '@/stores/settings';
import {
  LayoutDashboard,
  Building2,
  Users,
  AlertTriangle,
  FileText,
  Settings,
  LogOut,
  ChevronLeft,
  ChevronRight,
  Shield,
  ShieldCheck,
  CalendarClock,
  CheckCircle2,
  Activity,
  ClipboardList,
  BarChart2,
  Key,
  BookOpen,
} from 'lucide-vue-next';

const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();
const settingsStore = useSettingsStore();
const isCollapsed = ref(false);

function isNavActive(itemPath) {
  const current = route.path;
  if (itemPath === '/') {
    return current === '/' || current === '/dashboard';
  }
  return current === itemPath || current.startsWith(itemPath + '/');
}

const navItems = computed(() => [
  { name: 'Dashboard', path: '/', icon: LayoutDashboard },
  { name: 'Organizations (MDAs)', path: '/organizations', icon: Building2 },
  { name: 'Declarants', path: '/declarants', icon: Users },
  { name: 'Defaulters', path: '/defaulters', icon: AlertTriangle },
  { name: 'Declarations', path: '/declarations', icon: FileText, roles: ['director', 'admin', 'registry', 'viewer'] },
  { name: 'Declaration Due', path: '/declaration-due', icon: CalendarClock },
  { name: 'Asset Verification', path: '/asset-verification', icon: ShieldCheck, roles: ['director', 'admin', 'verification', 'viewer'] },
  { name: 'Visits', path: '/visits', icon: Activity, roles: ['director', 'admin', 'verification', 'viewer'] },
  { name: 'Activities', path: '/activities', icon: ClipboardList, roles: ['director', 'admin', 'verification', 'viewer'] },
  { name: 'Reports', path: '/reports', icon: BarChart2 },
  { name: 'Help / Manual', path: '/manual', icon: BookOpen },
  { name: 'Settings', path: '/settings', icon: Settings, roles: ['director', 'admin'] },
  { name: 'License', path: '/license', icon: Key, roles: ['director', 'admin'] },
].filter(item => !item.roles || item.roles.includes(authStore.userRole)));

function logout() {
  authStore.logout();
  router.push('/login');
}
</script>

<template>
  <aside
    :class="[
      'fixed left-0 top-0 h-screen bg-primary text-white z-40 transition-all duration-300 flex flex-col no-print',
      isCollapsed ? 'w-20' : 'w-sidebar',
    ]"
  >
    <!-- Logo / Header -->
    <div class="flex items-center justify-between h-16 px-4 border-b border-primary-light">
      <div v-if="!isCollapsed" class="flex items-center gap-3">
        <img
          src="/ccb-logo.png"
          alt="Code of Conduct Bureau Logo"
          class="h-14 w-14 rounded-full p-1 bg-white"
        />
        <div>
          <p class="font-semibold text-sm">CODE OF CONDUCT BUREAU</p>
          <p class="text-xs text-green-200 truncate">{{ settingsStore.stateName || 'State Office' }}</p>
        </div>
      </div>
      <div v-else class="flex justify-center">
        <img
          src="/ccb-logo.png"
          alt="Code of Conduct Bureau Logo"
          class="h-10 w-10 rounded-full p-1 bg-white"
        />
      </div>
      <button
        @click="isCollapsed = !isCollapsed"
        class="p-1.5 rounded-lg hover:bg-primary-light transition-colors"
        :aria-label="isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'"
      >
        <ChevronLeft v-if="!isCollapsed" class="w-5 h-5" />
        <ChevronRight v-else class="w-5 h-5" />
      </button>
    </div>

    <!-- Navigation -->
    <nav class="flex-1 overflow-y-auto px-3 py-4 space-y-1">
      <div v-if="!isCollapsed" class="px-3 py-2 text-xs font-semibold text-green-300 uppercase tracking-wider">
        MAIN MENU
      </div>
      <router-link
        v-for="item in navItems"
        :key="item.name"
        :to="item.path"
        class="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all hover:bg-primary-light"
        :class="[
          isNavActive(item.path) ? 'bg-primary-light text-white' : 'text-green-100',
          isCollapsed && 'justify-center'
        ]"
        :title="isCollapsed ? item.name : undefined"
      >
        <component :is="item.icon" class="w-5 h-5 flex-shrink-0" />
        <span v-if="!isCollapsed">{{ item.name }}</span>
      </router-link>
    </nav>

    <!-- Footer / User Info -->
    <div class="border-t border-primary-light p-3" v-if="!isCollapsed">
      <div class="flex items-center gap-3 mb-3">
        <div class="w-8 h-8 rounded-full bg-accent flex items-center justify-center">
          <span class="text-primary font-medium text-sm">
            {{ authStore.user?.full_name?.charAt(0) || 'U' }}
          </span>
        </div>
        <div class="flex-1 min-w-0">
          <p class="text-sm font-medium truncate">{{ authStore.user?.full_name }}</p>
          <p class="text-xs text-green-300 capitalize">{{ authStore.userRole }}</p>
        </div>
      </div>
      <button
        @click="logout"
        class="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-green-100 hover:bg-primary-light transition-colors"
      >
        <LogOut class="w-5 h-5" />
        <span>Logout</span>
      </button>
    </div>

    <div class="border-t border-primary-light p-2" v-else>
      <button
        @click="logout"
        class="w-full flex justify-center p-2 rounded-lg text-green-100 hover:bg-primary-light transition-colors"
        title="Logout"
      >
        <LogOut class="w-5 h-5" />
      </button>
    </div>
  </aside>
</template>

<style scoped>
/* Custom scrollbar */
::-webkit-scrollbar {
  width: 6px;
}
::-webkit-scrollbar-track {
  background: transparent;
}
::-webkit-scrollbar-thumb {
  background: #166534;
  border-radius: 3px;
}
</style>