<script setup>
import { ref, onMounted, computed } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { useSettingsStore } from '@/stores/settings';
import { Shield, Lock, User, Eye, EyeOff, AlertCircle } from 'lucide-vue-next';

const router = useRouter();
const authStore = useAuthStore();
const settingsStore = useSettingsStore();

const officeSubtitle = computed(() => {
  const office = settingsStore.settings?.office_name;
  const state = settingsStore.settings?.state_name;
  if (office && state) return `${office} · ${state}`;
  return office || state || 'State Office Management System';
});

const developerFooter = computed(() => {
  const brand = String(settingsStore.settings?.dev_company || '').trim();
  const name = String(settingsStore.settings?.dev_name || '').trim();
  return brand || name || '';
});

const username = ref('');
const password = ref('');
const showPassword = ref(false);
const isLoading = ref(false);
const error = ref('');

async function handleLogin() {
  error.value = '';
  isLoading.value = true;

  try {
    const success = await authStore.login(username.value, password.value);

    if (!success) {
      error.value = authStore.error || 'Login failed';
    } else {
      router.push('/');
    }
  } catch (err) {
    console.error('Login error:', err);
    error.value = String(err?.message || err);
  } finally {
    isLoading.value = false;
  }
}

function togglePasswordVisibility() {
  showPassword.value = !showPassword.value;
}

onMounted(async () => {
  // Check if already authenticated
  if (authStore.isAuthenticated) {
    router.push('/');
    return;
  }
  try {
    await settingsStore.loadSettings();
  } catch {
    // non-fatal before login
  }
  username.value = '';
  password.value = '';
});
</script>

<template>
  <div class="min-h-screen bg-background flex items-center justify-center p-4">
    <div class="w-full max-w-md">
      <!-- Logo -->
      <div class="flex justify-center mb-8">
        <img
          src="/ccb-logo.png"
          alt="Code of Conduct Bureau Logo"
          class="h-28 w-28 object-contain"
        />
      </div>

      <!-- Title -->
      <div class="text-center mb-8">
        <h1 class="text-2xl font-bold text-text-primary mb-1">CODE OF CONDUCT BUREAU</h1>
        <p class="text-sm text-text-secondary">{{ officeSubtitle }}</p>
      </div>

      <!-- Login Card -->
      <div class="card p-6">
        <form @submit.prevent="handleLogin" class="space-y-5">
          <!-- Error Message -->
          <div v-if="error" class="flex items-center gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm" role="alert">
            <AlertCircle class="w-5 h-5 flex-shrink-0" />
            <span>{{ error }}</span>
          </div>

          <!-- Username -->
          <div>
            <label for="username" class="label-field">Username</label>
            <div class="relative">
              <User class="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-text-secondary" />
              <input
                id="username"
                v-model="username"
                type="text"
                autocomplete="username"
                placeholder="Enter your username"
                class="input-field pl-10"
                @keyup.enter="handleLogin"
                :disabled="isLoading"
                required
              />
            </div>
          </div>

          <!-- Password -->
          <div>
            <label for="password" class="label-field">Password</label>
            <div class="relative">
              <Lock class="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-text-secondary" />
              <input
                id="password"
                v-model="password"
                :type="showPassword ? 'text' : 'password'"
                autocomplete="current-password"
                placeholder="Enter your password"
                class="input-field pl-10 pr-10"
                @keyup.enter="handleLogin"
                :disabled="isLoading"
                required
              />
              <button
                type="button"
                @click="togglePasswordVisibility"
                class="absolute right-3 top-1/2 -translate-y-1/2 text-text-secondary hover:text-text-primary transition-colors"
                :aria-label="showPassword ? 'Hide password' : 'Show password'"
              >
                <Eye v-if="!showPassword" class="w-5 h-5" />
                <EyeOff v-else class="w-5 h-5" />
              </button>
            </div>
          </div>

          <!-- Submit Button -->
          <button
            type="submit"
            :disabled="isLoading || !username || !password"
            class="btn-primary w-full py-2.5"
          >
            <span v-if="isLoading" class="flex items-center justify-center gap-2">
              <svg class="animate-spin h-5 w-5" viewBox="0 0 24 24">
                <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" fill="none" />
                <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
              Signing in...
            </span>
            <span v-else>Sign In</span>
          </button>
        </form>
      </div>

      <!-- Footer -->
      <div class="text-center text-xs text-text-secondary mt-6 space-y-1">
        <p>Code of Conduct Bureau &copy; {{ new Date().getFullYear() }}</p>
        <p v-if="developerFooter" class="text-[11px] text-gray-400">
          Developed by {{ developerFooter }}
        </p>
      </div>
    </div>
  </div>
</template>

<style scoped>
input:focus {
  outline: none;
}
</style>