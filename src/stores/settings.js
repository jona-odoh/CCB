// Settings store - Pinia
import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { db } from '@/services/db';

export const useSettingsStore = defineStore('settings', () => {
  const settings = ref({});
  const isLoading = ref(false);

  const stateName = computed(() => settings.value.state_name || '');
  const officeName = computed(() => settings.value.office_name || 'Code of Conduct Bureau');
  const stateCode = computed(() => settings.value.state_code || '');
  const slipPrefix = computed(() => settings.value.slip_prefix || 'CCB');
  const nextSlipNumber = computed(() => parseInt(settings.value.next_slip_number || '1', 10));
  const mustChangePassword = computed(() => settings.value.must_change_password === '1');

  async function loadSettings() {
    isLoading.value = true;
    try {
      const rows = await db.select(`SELECT key, value FROM settings`);
      const newSettings = {};
      for (const row of rows) {
        newSettings[row.key] = row.value;
      }
      settings.value = newSettings;
    } catch (error) {
      console.error('Failed to load settings:', error);
    } finally {
      isLoading.value = false;
    }
  }

  async function updateSetting(key, value) {
    try {
      await db.execute(
        `UPDATE settings SET value = ? WHERE key = ?`,
        [value, key]
      );
      settings.value[key] = value;
      return true;
    } catch (error) {
      console.error('Failed to update setting:', error);
      return false;
    }
  }

  async function updateMultiple(updates) {
    try {
      const statements = Object.entries(updates).map(([key, value]) => ({
        sql: `UPDATE settings SET value = ? WHERE key = ?`,
        params: [value, key],
      }));
      await db.transaction(statements);
      settings.value = { ...settings.value, ...updates };
      return true;
    } catch (error) {
      console.error('Failed to update settings:', error);
      return false;
    }
  }

  return {
    settings,
    isLoading,
    stateName,
    officeName,
    stateCode,
    slipPrefix,
    nextSlipNumber,
    mustChangePassword,
    loadSettings,
    updateSetting,
    updateMultiple,
  };
}, {
  persist: true,
});