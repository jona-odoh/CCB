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
        `INSERT INTO settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        [key, value]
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
        sql: `INSERT INTO settings (key, value) VALUES (?, ?)
              ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        params: [key, value],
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
    mustChangePassword,
    loadSettings,
    updateSetting,
    updateMultiple,
  };
}, {
  persist: true,
});