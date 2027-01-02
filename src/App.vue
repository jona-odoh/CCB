<script setup>
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import Sidebar from '@/components/Sidebar.vue';
import Topbar from '@/components/Topbar.vue';
import ToastContainer from '@/components/ToastContainer.vue';
import PrintHost from '@/components/PrintHost.vue';

const route = useRoute();
const authStore = useAuthStore();

const isAppLayout = computed(() => route.meta.layout !== 'blank');
const mainClass = computed(() => [
  'min-h-screen transition-all duration-300',
  isAppLayout.value ? 'pt-16' : '',
  isAppLayout.value && authStore.isAuthenticated ? 'ml-sidebar' : '',
].filter(Boolean).join(' '));
</script>

<template>
  <div class="app-shell min-h-screen bg-background font-sans">
    <Sidebar v-if="isAppLayout && authStore.isAuthenticated" />
    <Topbar v-if="isAppLayout && authStore.isAuthenticated" />
    <main :class="mainClass">
      <router-view />
    </main>
    <ToastContainer />
  </div>
  <PrintHost />
</template>

<style scoped>
.ml-sidebar {
  margin-left: 260px;
}

@media print {
  .ml-sidebar {
    margin-left: 0 !important;
  }
}
</style>
