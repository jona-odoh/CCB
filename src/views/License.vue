<script setup>
import { ref, onMounted, computed } from 'vue';
import { useAuthStore } from '@/stores/auth';
import { useSettingsStore } from '@/stores/settings';
import { useLicenseStore } from '@/stores/license';
import { audit } from '@/services/audit';
import { activateLicense, importLicenseFromFile } from '@/services/license';
import { toast } from '@/composables/useToast';
import { Copy, Shield, Key, AlertCircle, CheckCircle, Loader2, Upload } from 'lucide-vue-next';

const authStore = useAuthStore();
const settingsStore = useSettingsStore();
const licenseStore = useLicenseStore();
const canActivate = computed(() => authStore.isDirector);

const licenseState = computed(() => licenseStore.state);
const machineId = computed(() => licenseStore.machineId);
const isLoading = computed(() => licenseStore.isLoading);
const activationKey = ref('');
const isActivating = ref(false);
const activationError = ref('');
const activationSuccess = ref('');
const licenseFileInput = ref(null);

async function loadLicenseState() {
  await licenseStore.refresh();
}

async function handleActivate() {
  if (!canActivate.value) {
    activationError.value = 'Only the Director can activate or renew the license.';
    return;
  }
  if (!activationKey.value.trim()) {
    activationError.value = 'Please enter an activation key';
    return;
  }
  
  activationError.value = '';
  activationSuccess.value = '';
  isActivating.value = true;
  
  try {
    const result = await activateLicense(activationKey.value.trim());
    if (result.success) {
      await audit.update('license', 'single', { state: result.payload?.state, expiry: result.payload?.expiry });
      activationSuccess.value = 'License activated successfully!';
      toast.success('License activated successfully!');
      activationKey.value = '';
      await licenseStore.refresh();
      await settingsStore.loadSettings();
      setTimeout(() => { activationSuccess.value = ''; }, 5000);
    } else {
      activationError.value = result.error || 'Activation failed';
      toast.error(activationError.value);
    }
  } catch (error) {
    activationError.value = String(error?.message || error);
    toast.error(activationError.value);
  } finally {
    isActivating.value = false;
  }
}

async function handleFileImport(event) {
  const file = event.target?.files?.[0];
  if (!file) return;
  if (!canActivate.value) {
    activationError.value = 'Only the Director can activate or renew the license.';
    return;
  }
  
  activationError.value = '';
  activationSuccess.value = '';
  isActivating.value = true;
  
  try {
    const result = await importLicenseFromFile(file);
    if (result.success) {
      await audit.update('license', 'single', { state: result.payload?.state, expiry: result.payload?.expiry, source: 'file' });
      activationSuccess.value = 'License imported and activated successfully!';
      toast.success('License imported and activated successfully!');
      await licenseStore.refresh();
      await settingsStore.loadSettings();
      setTimeout(() => { activationSuccess.value = ''; }, 5000);
    } else {
      activationError.value = result.error || 'Import failed';
      toast.error(activationError.value);
    }
  } catch (error) {
    activationError.value = String(error?.message || error);
    toast.error(activationError.value);
  } finally {
    isActivating.value = false;
    if (licenseFileInput.value) licenseFileInput.value.value = '';
  }
}

async function copyMachineId() {
  try {
    await navigator.clipboard.writeText(machineId.value);
    toast.success('Machine ID copied to clipboard');
  } catch (err) {
    toast.error('Failed to copy Machine ID: ' + String(err?.message || err));
  }
}

function formatDate(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('en-GB');
}

function getStatusClass(type) {
  switch (type) {
    case 'trial': return 'bg-amber-100 text-amber-800 border-amber-200';
    case 'licensed': return 'bg-green-100 text-green-800 border-green-200';
    case 'grace': return 'bg-amber-100 text-amber-800 border-amber-200';
    case 'expired': return 'bg-red-100 text-red-800 border-red-200';
    case 'invalid': return 'bg-red-100 text-red-800 border-red-200';
    default: return 'bg-gray-100 text-gray-800 border-gray-200';
  }
}

function getStatusIcon(type) {
  switch (type) {
    case 'trial': return AlertCircle;
    case 'licensed': return CheckCircle;
    case 'grace': return AlertCircle;
    case 'expired': return Shield;
    default: return Shield;
  }
}

onMounted(() => {
  loadLicenseState();
});
</script>

<template>
  <div class="p-6 space-y-6 max-w-3xl mx-auto">
    <!-- Header -->
    <div>
      <h1 class="text-2xl font-bold text-text-primary flex items-center gap-3">
        <Shield class="w-6 h-6 text-primary" />
        License & Activation
      </h1>
      <p class="text-text-secondary mt-1">Manage your CCB State Office license, trial period, and renewals</p>
    </div>

    <!-- Status Card -->
    <div class="card p-6">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <div class="flex items-center gap-3">
          <component :is="getStatusIcon(licenseState?.type)" :class="licenseState?.type === 'licensed' ? 'text-green-600' : licenseState?.type === 'expired' ? 'text-red-600' : 'text-amber-600'" />
          <div>
            <p class="text-lg font-semibold text-text-primary">{{ licenseState?.label || 'Loading...' }}</p>
            <p class="text-sm text-text-secondary">{{ licenseState?.bannerMessage || '' }}</p>
          </div>
        </div>
        <div class="flex items-center gap-2">
          <span class="px-3 py-1 rounded-full border text-sm font-medium" :class="getStatusClass(licenseState?.type)">
            {{ licenseState?.type?.toUpperCase() || 'LOADING' }}
          </span>
        </div>
      </div>

      <!-- Details Grid -->
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
        <div class="p-4 bg-gray-50 rounded-lg">
          <p class="text-xs text-text-secondary uppercase tracking-wide mb-1">Machine ID</p>
          <div class="flex items-center gap-2">
            <code class="flex-1 text-sm font-mono bg-white px-3 py-2 rounded border border-border break-all">{{ machineId }}</code>
            <button @click="copyMachineId" class="btn-ghost p-2 text-text-secondary hover:text-primary" title="Copy Machine ID">
              <Copy class="w-4 h-4" />
            </button>
          </div>
          <p class="text-xs text-text-secondary mt-1">Share this Machine ID with your software vendor when requesting a license key</p>
        </div>

        <div v-if="licenseState?.type === 'licensed' || licenseState?.type === 'grace'" class="p-4 bg-gray-50 rounded-lg">
          <p class="text-xs text-text-secondary uppercase tracking-wide mb-1">License Details</p>
          <div class="space-y-1 text-sm">
            <div class="flex justify-between">
              <span class="text-text-secondary">License ID:</span>
              <span
                v-if="licenseState.licenseId"
                class="font-mono font-medium uppercase"
                :title="licenseState.licenseId"
              >{{ licenseState.licenseId.slice(0, 8) }}</span>
              <span v-else class="px-1.5 py-0.5 rounded bg-gray-200 text-gray-700 text-xs font-medium">Legacy</span>
            </div>
            <div class="flex justify-between"><span class="text-text-secondary">State:</span><span class="font-medium">{{ licenseState.state }}</span></div>
            <div class="flex justify-between"><span class="text-text-secondary">Office:</span><span class="font-medium">{{ licenseState.office }}</span></div>
            <div class="flex justify-between"><span class="text-text-secondary">Plan:</span><span class="font-medium capitalize">{{ licenseState.permanent ? 'Permanent' : licenseState.plan }}</span></div>
            <div v-if="licenseState.version" class="flex justify-between"><span class="text-text-secondary">Version:</span><span class="font-medium">{{ licenseState.version }}</span></div>
            <div class="flex justify-between">
              <span class="text-text-secondary">Machine:</span>
              <span class="font-mono text-xs font-medium" :class="licenseState.machineBound ? 'text-text-primary' : 'text-amber-700'">
                {{ licenseState.machineBound ? licenseState.machineId : 'Not bound' }}
              </span>
            </div>
            <div class="flex justify-between"><span class="text-text-secondary">Issued:</span><span class="font-medium">{{ formatDate(licenseState.issued) }}</span></div>
            <div class="flex justify-between"><span class="text-text-secondary">Expires:</span><span class="font-medium" :class="licenseState.permanent ? 'text-green-700' : ''">{{ licenseState.permanent ? 'Never' : formatDate(licenseState.expiry) }}</span></div>
            <div v-if="!licenseState.permanent" class="flex justify-between"><span class="text-text-secondary">Days Left:</span><span class="font-medium" :class="licenseState.daysRemaining <= 14 ? 'text-amber-600' : 'text-green-600'">{{ licenseState.daysRemaining }} days</span></div>
          </div>
        </div>

        <div v-else-if="licenseState?.type === 'invalid'" class="p-4 bg-red-50 border border-red-200 rounded-lg">
          <p class="text-xs text-red-700 font-semibold uppercase tracking-wide mb-1">
            {{ licenseState.stateMismatch ? 'License State Mismatch' : 'Invalid License' }}
          </p>
          <p class="text-sm text-red-800 font-medium mb-2">{{ licenseState.bannerMessage }}</p>
          <div class="space-y-1 text-xs text-red-900">
            <div v-if="licenseState.state" class="flex justify-between"><span>License State:</span><span class="font-semibold">{{ licenseState.state }}</span></div>
            <div v-if="licenseState.expectedState" class="flex justify-between"><span>App State:</span><span class="font-semibold">{{ licenseState.expectedState }}</span></div>
            <div class="flex justify-between">
              <span>License ID:</span>
              <span class="font-mono">{{ licenseState.licenseId ? licenseState.licenseId.slice(0, 8).toUpperCase() : 'Legacy' }}</span>
            </div>
          </div>
        </div>

        <div v-else-if="licenseState?.type === 'trial'" class="p-4 bg-gray-50 rounded-lg">
          <p class="text-xs text-text-secondary uppercase tracking-wide mb-1">Trial Period</p>
          <div class="space-y-1 text-sm">
            <div class="flex justify-between"><span class="text-text-secondary">Days Remaining:</span><span class="font-medium text-amber-600">{{ licenseState.daysRemaining }} days</span></div>
            <div class="flex justify-between"><span class="text-text-secondary">Status:</span><span class="font-medium">Trial (30 days from first setup)</span></div>
          </div>
        </div>

        <div v-else class="p-4 bg-gray-50 rounded-lg">
          <p class="text-xs text-text-secondary uppercase tracking-wide mb-1">License Required</p>
          <p class="text-sm text-text-secondary">No valid license found. Please activate to continue using full features.</p>
        </div>
      </div>

      <!-- Activation Form (Director only; hidden when permanently licensed) -->
      <div v-if="!licenseState?.permanent" class="border-t border-border pt-6">
        <h3 class="text-lg font-semibold text-text-primary mb-4 flex items-center gap-2">
          <Key class="w-5 h-5" />
          Activate / Renew License
        </h3>

        <div v-if="!canActivate" class="p-4 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800">
          Only the <strong>Director</strong> role can activate or renew the office license. Share the Machine ID above with the Director.
        </div>

        <template v-else>
        <p class="text-sm text-text-secondary mb-4">
          Enter the license key provided by your software vendor, or import a license file (.txt / .lic).
        </p>

        <!-- Success Message -->
        <div v-if="activationSuccess" class="mb-4 p-3 bg-green-50 border border-green-200 rounded-lg text-green-700 flex items-center gap-2">
          <CheckCircle class="w-5 h-5 flex-shrink-0" />
          {{ activationSuccess }}
        </div>

        <!-- Error Message -->
        <div v-if="activationError" class="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 flex items-center gap-2">
          <AlertCircle class="w-5 h-5 flex-shrink-0" />
          {{ activationError }}
        </div>

        <!-- Key Input -->
        <div class="space-y-4">
          <div>
            <label class="label-field">Activation Key</label>
            <textarea
              v-model="activationKey"
              rows="4"
              class="input-field font-mono text-sm"
              placeholder="Paste license key here (format: xxxxx.yyyyy)..."
              :disabled="isActivating"
            ></textarea>
            <p class="text-xs text-text-secondary mt-1">Key format: base64url(payload).base64url(signature)</p>
          </div>

          <input
            ref="licenseFileInput"
            type="file"
            accept=".txt,.lic,.key"
            class="hidden"
            @change="handleFileImport"
          />

          <div class="flex flex-col sm:flex-row gap-3">
            <button
              @click="handleActivate"
              :disabled="isActivating || !activationKey.trim()"
              class="btn-primary flex items-center justify-center gap-2"
            >
              <Loader2 v-if="isActivating" class="w-4 h-4 animate-spin" />
              <Key v-else class="w-4 h-4" />
              {{ isActivating ? 'Activating...' : 'Activate License' }}
            </button>

            <button
              type="button"
              @click="licenseFileInput?.click()"
              :disabled="isActivating"
              class="btn-secondary flex items-center justify-center gap-2"
            >
              <Upload class="w-4 h-4" />
              Import from File
            </button>
          </div>
        </div>
        </template>
      </div>
    </div>

    <!-- Read-Only Mode Notice -->
    <div v-if="licenseState?.readOnly" class="card p-6 bg-red-50 border-red-200">
      <div class="flex items-start gap-3">
        <AlertCircle class="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
        <div>
          <h3 class="font-semibold text-red-800">Read-Only Mode Active</h3>
          <p class="text-sm text-red-700 mt-1">
            <template v-if="licenseState?.stateMismatch">
              {{ licenseState.bannerMessage }}
            </template>
            <template v-else-if="licenseState?.type === 'invalid'">
              Your stored license is invalid.
            </template>
            <template v-else>
              Your license has expired.
            </template>
            You can still <strong>view, search, print slips/reports, export, and backup</strong> data.
            The following actions are blocked until you activate a valid license:
          </p>
          <ul class="text-sm text-red-700 mt-2 list-disc list-inside space-y-1">
            <li>Add/edit organizations, declarants, declarations</li>
            <li>Receive new declarations</li>
            <li>Import Excel data</li>
            <li>Schedule visits or create activities</li>
            <li>Manage users (admin only)</li>
          </ul>
          <p class="text-sm text-red-700 mt-2">Enter a valid activation key above to restore full functionality.</p>
        </div>
      </div>
    </div>

    <!-- Trial Expiring Banner -->
    <div v-else-if="licenseState?.showBanner && licenseState?.type === 'trial' && licenseState.daysRemaining <= 7" class="card p-4 bg-amber-50 border-amber-200">
      <div class="flex items-center gap-3">
        <AlertCircle class="w-5 h-5 text-amber-600 flex-shrink-0" />
        <div>
          <p class="font-medium text-amber-800">{{ licenseState.bannerMessage }}</p>
          <p class="text-sm text-amber-700 mt-1">Contact your software vendor to obtain your license key before the trial expires.</p>
        </div>
      </div>
    </div>

    <!-- Grace Period Banner -->
    <div v-else-if="licenseState?.showBanner && licenseState?.type === 'grace'" class="card p-4 bg-amber-50 border-amber-200">
      <div class="flex items-center gap-3">
        <AlertCircle class="w-5 h-5 text-amber-600 flex-shrink-0" />
        <div>
          <p class="font-medium text-amber-800">{{ licenseState.bannerMessage }}</p>
          <p class="text-sm text-amber-700 mt-1">Enter a renewal key to extend your license.</p>
        </div>
      </div>
    </div>
  </div>
</template>