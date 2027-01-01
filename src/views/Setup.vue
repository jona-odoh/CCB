<script setup>
import { ref, onMounted, computed } from 'vue';
import { useRouter } from 'vue-router';
import { useSettingsStore } from '@/stores/settings';
import { db } from '@/services/db';
import { Loader2, Check, ChevronRight } from 'lucide-vue-next';

const router = useRouter();
const settingsStore = useSettingsStore();

const isLoading = ref(false);
const error = ref('');
const success = ref(false);

const states = [
  { code: 'AB', name: 'Abia' },
  { code: 'AD', name: 'Adamawa' },
  { code: 'AK', name: 'Akwa Ibom' },
  { code: 'AN', name: 'Anambra' },
  { code: 'BA', name: 'Bauchi' },
  { code: 'BY', name: 'Bayelsa' },
  { code: 'BE', name: 'Benue' },
  { code: 'BO', name: 'Borno' },
  { code: 'CR', name: 'Cross River' },
  { code: 'DE', name: 'Delta' },
  { code: 'EB', name: 'Ebonyi' },
  { code: 'ED', name: 'Edo' },
  { code: 'EK', name: 'Ekiti' },
  { code: 'EN', name: 'Enugu' },
  { code: 'GO', name: 'Gombe' },
  { code: 'IM', name: 'Imo' },
  { code: 'JI', name: 'Jigawa' },
  { code: 'KD', name: 'Kaduna' },
  { code: 'KN', name: 'Kano' },
  { code: 'KT', name: 'Katsina' },
  { code: 'KE', name: 'Kebbi' },
  { code: 'KO', name: 'Kogi' },
  { code: 'KW', name: 'Kwara' },
  { code: 'LA', name: 'Lagos' },
  { code: 'NA', name: 'Nasarawa' },
  { code: 'NI', name: 'Niger' },
  { code: 'OG', name: 'Ogun' },
  { code: 'ON', name: 'Ondo' },
  { code: 'OS', name: 'Osun' },
  { code: 'OY', name: 'Oyo' },
  { code: 'PL', name: 'Plateau' },
  { code: 'RI', name: 'Rivers' },
  { code: 'SO', name: 'Sokoto' },
  { code: 'TA', name: 'Taraba' },
  { code: 'YO', name: 'Yobe' },
  { code: 'ZA', name: 'Zamfara' },
  { code: 'FC', name: 'FCT Abuja' },
];

const formData = ref({
  state_code: '',
  state_name: '',
  office_name: '',
  slip_prefix: '',
});

const showPasswordNote = ref(false);

function autoFillFromState() {
  const selectedState = states.find(s => s.code === formData.value.state_code);
  if (!selectedState) {
    formData.value.state_name = '';
    formData.value.office_name = '';
    formData.value.slip_prefix = '';
    return;
  }

  formData.value.state_name = selectedState.name;
  
  if (selectedState.code === 'FC') {
    formData.value.office_name = 'Code of Conduct Bureau, FCT Office';
    formData.value.slip_prefix = 'CCB/FCT';
  } else {
    formData.value.office_name = `Code of Conduct Bureau, ${selectedState.name} State Office`;
    formData.value.slip_prefix = `CCB/${selectedState.code.toUpperCase()}`;
  }
}

async function handleSetup() {
  error.value = '';
  success.value = false;
  isLoading.value = true;

  // Validate required fields
  if (!formData.value.state_code || !formData.value.state_name || !formData.value.office_name || !formData.value.slip_prefix) {
    error.value = 'Please fill in all required fields';
    isLoading.value = false;
    return;
  }

  try {
    // Save to settings table
    await db.execute(
      `UPDATE settings SET value = ?, updated_at = ? WHERE key = 'state_name'`,
      [formData.value.state_name, db.nowISO()]
    );
    await db.execute(
      `UPDATE settings SET value = ?, updated_at = ? WHERE key = 'office_name'`,
      [formData.value.office_name, db.nowISO()]
    );
    await db.execute(
      `UPDATE settings SET value = ?, updated_at = ? WHERE key = 'slip_prefix'`,
      [formData.value.slip_prefix, db.nowISO()]
    );

    // Reload settings store
    await settingsStore.loadSettings();

    success.value = true;
    
    // Navigate to dashboard after short delay
    setTimeout(() => {
      router.push('/');
    }, 1500);
  } catch (err) {
    console.error('Setup failed:', err);
    error.value = 'Failed to save settings. Please try again.';
  } finally {
    isLoading.value = false;
  }
}

onMounted(async () => {
  // Check if already configured
  await settingsStore.loadSettings();
  if (settingsStore.stateName) {
    router.push('/');
    return;
  }
  
  // Check if user is authenticated
  const authStore = (await import('@/stores/auth')).useAuthStore();
  if (!authStore.isAuthenticated) {
    router.push('/login');
    return;
  }
});
</script>

<template>
  <div class="min-h-screen bg-background flex items-center justify-center p-4">
    <div class="w-full max-w-2xl">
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
        <h1 class="text-2xl font-bold text-text-primary mb-2">CODE OF CONDUCT BUREAU</h1>
        <p class="text-sm text-text-secondary">First-Time Setup — State Office Configuration</p>
        <p class="text-xs text-accent mt-1">Version 1.0.0 · Trial License</p>
      </div>

      <!-- Setup Card -->
      <div class="card p-6">
        <div class="mb-6">
          <div class="flex items-center gap-4 mb-4">
            <div class="flex-1 h-1 bg-gray-200" />
            <div class="flex items-center gap-2 text-sm text-text-secondary">
              <span class="w-6 h-6 rounded-full bg-primary text-white flex items-center justify-center text-xs font-bold">1</span>
              <span>Select State</span>
            </div>
            <div class="flex-1 h-1 bg-primary" />
            <div class="flex items-center gap-2 text-sm text-primary font-medium">
              <span class="w-6 h-6 rounded-full bg-primary text-white flex items-center justify-center text-xs font-bold">2</span>
              <span>Configure Office</span>
            </div>
            <div class="flex-1 h-1 bg-gray-200" />
            <div class="flex items-center gap-2 text-sm text-text-secondary">
              <span class="w-6 h-6 rounded-full border-2 border-primary text-primary flex items-center justify-center text-xs font-bold">3</span>
              <span>Complete</span>
            </div>
          </div>
        </div>

        <!-- Error/Success Messages -->
        <div v-if="error" class="flex items-center gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm mb-4" role="alert">
          <svg class="w-5 h-5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
          <span>{{ error }}</span>
        </div>

        <div v-if="success" class="flex items-center gap-2 p-3 bg-green-50 border border-green-200 rounded-lg text-green-700 text-sm mb-4" role="status">
          <Check class="w-5 h-5 flex-shrink-0" />
          <span>Setup complete! Redirecting to dashboard...</span>
        </div>

        <form @submit.prevent="handleSetup" class="space-y-5" v-if="!success">
          <!-- State Selection -->
          <div>
            <label class="label-field">Select State *</label>
            <select
              v-model="formData.state_code"
              @change="autoFillFromState"
              class="input-field"
              required
            >
              <option value="">Select your state...</option>
              <option v-for="state in states" :key="state.code" :value="state.code">
                {{ state.name }}{{ state.code === 'FC' ? ' (FCT Abuja)' : '' }}
              </option>
            </select>
          </div>

          <!-- State Name (auto-filled) -->
          <div>
            <label class="label-field">State Name *</label>
            <input
              v-model="formData.state_name"
              type="text"
              class="input-field"
              required
              readonly
            />
            <p class="text-xs text-text-secondary mt-1">Auto-filled based on state selection</p>
          </div>

          <!-- Office Name (auto-filled, editable) -->
          <div>
            <label class="label-field">Office Name *</label>
            <input
              v-model="formData.office_name"
              type="text"
              class="input-field"
              required
              placeholder="e.g. Code of Conduct Bureau, Lagos State Office"
            />
            <p class="text-xs text-text-secondary mt-1">Editable — appears on acknowledgement slips and reports</p>
          </div>

          <!-- Slip Prefix (auto-generated, editable) -->
          <div>
            <label class="label-field">Slip Prefix *</label>
            <input
              v-model="formData.slip_prefix"
              type="text"
              class="input-field"
              required
              placeholder="e.g. CCB/LAG"
            />
            <p class="text-xs text-text-secondary mt-1">Format: PREFIX/YEAR/NUMBER (e.g. CCB/LAG/2027/000001). Editable.</p>
          </div>

          <!-- Submit Button -->
          <button
            type="submit"
            :disabled="isLoading"
            class="btn-primary w-full py-3 flex items-center justify-center gap-2"
          >
            <span v-if="isLoading" class="flex items-center gap-2">
              <Loader2 class="w-5 h-5 animate-spin" />
              Saving Settings...
            </span>
            <span v-else class="flex items-center gap-2">
              Complete Setup
              <ChevronRight class="w-4 h-4" />
            </span>
          </button>
        </form>

        <!-- Note about first login -->
        <div v-if="!success" class="mt-6 p-4 bg-amber-50 border border-amber-200 rounded-lg">
          <p class="text-sm text-amber-800">
            <strong>Note:</strong> First login uses <code class="bg-white px-1 rounded">admin</code> / <code class="bg-white px-1 rounded">admin123</code>.
            You will be prompted to change your password after first login in Settings → Security.
          </p>
        </div>
      </div>

      <!-- Footer -->
      <p class="text-center text-xs text-text-secondary mt-6">
        Code of Conduct Bureau &copy; {{ new Date().getFullYear() }}
      </p>
    </div>
  </div>
</template>

<style scoped>
input:focus {
  outline: none;
}
input[readonly] {
  background-color: #f9fafb;
  cursor: not-allowed;
}
</style>