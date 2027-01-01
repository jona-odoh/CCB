import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { getLicenseState, getMachineId } from '@/services/license';

export const useLicenseStore = defineStore('license', () => {
  const state = ref(null);
  const machineId = ref('');
  const isLoading = ref(false);

  const isReadOnly = computed(() => !!state.value?.readOnly);

  async function refresh() {
    isLoading.value = true;
    try {
      state.value = await getLicenseState();
      machineId.value = await getMachineId();
    } catch (err) {
      console.error('Failed to refresh license state:', err);
      state.value = {
        type: 'error',
        label: 'License Error',
        daysRemaining: 0,
        showBanner: true,
        bannerMessage: 'Could not verify license status: ' + String(err?.message || err),
        readOnly: false,
      };
    } finally {
      isLoading.value = false;
    }
    return state.value;
  }

  return {
    state,
    machineId,
    isLoading,
    isReadOnly,
    refresh,
  };
});
