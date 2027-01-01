<script setup>
import { onMounted } from "vue";
import { useRouter } from "vue-router";
import { useAuthStore } from "@/stores/auth";
import Sidebar from "@/components/Sidebar.vue";
import Topbar from "@/components/Topbar.vue";

const router = useRouter();
const authStore = useAuthStore();

onMounted(async () => {
  await authStore.initAuth();
});
</script>

<template>
  <div class="min-h-screen bg-background font-sans">
    <Sidebar v-if="authStore.isAuthenticated" />
    <Topbar v-if="authStore.isAuthenticated" />
    <main 
      :class="authStore.isAuthenticated ? 'ml-sidebar' : ''" 
      class="min-h-screen transition-all duration-300 pt-16"
    >
      <router-view />
    </main>
  </div>
</template>

<style scoped>
.ml-sidebar {
  margin-left: 260px;
}
</style>