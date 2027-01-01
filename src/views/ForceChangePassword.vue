<script setup>
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { useSettingsStore } from '@/stores/settings';
import { toast } from '@/composables/useToast';
import { Lock, AlertCircle, ShieldCheck } from 'lucide-vue-next';

const router = useRouter();
const authStore = useAuthStore();
const settingsStore = useSettingsStore();

const currentPassword = ref('');
const newPassword = ref('');
const confirmPassword = ref('');
const isSaving = ref(false);
const error = ref('');

async function handleSubmit() {
  error.value = '';
  if (!currentPassword.value || !newPassword.value || !confirmPassword.value) {
    error.value = 'All fields are required.';
    return;
  }
  if (newPassword.value.length < 6) {
    error.value = 'New password must be at least 6 characters.';
    return;
  }
  if (newPassword.value === currentPassword.value) {
    error.value = 'New password must be different from your current password.';
    return;
  }
  if (newPassword.value !== confirmPassword.value) {
    error.value = 'New password and confirmation do not match.';
    return;
  }

  isSaving.value = true;
  try {
    const result = await authStore.changePassword(currentPassword.value, newPassword.value);
    if (!result.success) {
      error.value = result.error || 'Failed to update password.';
      return;
    }
    toast.success('Password updated successfully.');
    await settingsStore.loadSettings();
    if (!settingsStore.stateName) {
      router.replace({ name: 'Setup' });
    } else {
      router.replace({ name: 'Dashboard' });
    }
  } catch (err) {
    error.value = String(err?.message || err);
  } finally {
    isSaving.value = false;
  }
}

function handleLogout() {
  authStore.logout();
  router.replace({ name: 'Login' });
}
</script>

<template>
  <div class="min-h-screen bg-background flex items-center justify-center p-4">
    <div class="w-full max-w-md">
      <div class="flex justify-center mb-6">
        <img src="/ccb-logo.png" alt="Code of Conduct Bureau" class="h-20 w-20 object-contain" />
      </div>

      <div class="text-center mb-6">
        <h1 class="text-2xl font-bold text-text-primary flex items-center justify-center gap-2">
          <ShieldCheck class="w-6 h-6 text-primary" />
          Password Change Required
        </h1>
        <p class="text-sm text-text-secondary mt-1">
          For security, you must change your default password before accessing the dashboard.
        </p>
      </div>

      <div class="card p-6">
        <form @submit.prevent="handleSubmit" class="space-y-4">
          <div v-if="error" class="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm flex items-center gap-2" role="alert">
            <AlertCircle class="w-5 h-5 flex-shrink-0" />
            <span>{{ error }}</span>
          </div>

          <div>
            <label class="label-field">Current Password *</label>
            <div class="relative">
              <Lock class="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-secondary" />
              <input
                v-model="currentPassword"
                type="password"
                class="input-field pl-9"
                placeholder="Enter current password"
                autocomplete="current-password"
                required
                :disabled="isSaving"
              />
            </div>
          </div>

          <div>
            <label class="label-field">New Password *</label>
            <div class="relative">
              <Lock class="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-secondary" />
              <input
                v-model="newPassword"
                type="password"
                class="input-field pl-9"
                placeholder="Minimum 6 characters"
                autocomplete="new-password"
                minlength="6"
                required
                :disabled="isSaving"
              />
            </div>
          </div>

          <div>
            <label class="label-field">Confirm New Password *</label>
            <div class="relative">
              <Lock class="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-secondary" />
              <input
                v-model="confirmPassword"
                type="password"
                class="input-field pl-9"
                placeholder="Re-enter new password"
                autocomplete="new-password"
                minlength="6"
                required
                :disabled="isSaving"
              />
            </div>
          </div>

          <button type="submit" :disabled="isSaving" class="btn-primary w-full py-2.5">
            {{ isSaving ? 'Updating Password...' : 'Update Password & Continue' }}
          </button>

          <button type="button" @click="handleLogout" class="btn-ghost w-full text-sm text-text-secondary">
            Sign out
          </button>
        </form>
      </div>
    </div>
  </div>
</template>
