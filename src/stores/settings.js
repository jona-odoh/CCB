// Settings store - Pinia
import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { db } from '@/services/db';

export const useSettingsStore = defineStore('settings', () => {
  const settings = ref<Record<string, string>>({});
  const isLoading = ref(false);

  const stateName = computed(() => settings.value.state_name || 'Kogi State');
  const officeName = computed(() => settings.value.office_name || 'Code of Conduct Bureau, State Office');
  const slipPrefix = computed(() => settings.value.slip_prefix || 'CCB/KOG');
  const nextSlipNumber = computed(() => parseInt(settings.value.next_slip_number || '1', 10));
  const mustChangePassword = computed(() => settings.value.must_change_password === '1');

  async function loadSettings(): Promise<void> {
    isLoading.value = true;
    try {
      const rows = await db.select(`SELECT key, value FROM settings`);
      const newSettings: Record<string, string> = {};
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

  async function updateSetting(key: string, value: string): Promise<boolean> {
    try {
      await db.execute(
        `UPDATE settings SET value = ?, updated_at = ? WHERE key = ?`,
        [value, db.nowISO(), key]
      );
      settings.value[key] = value;
      return true;
    } catch (error) {
      console.error('Failed to update setting:', error);
      return false;
    }
  }

  async function updateMultiple(updates: Record<string, string>): Promise<boolean> {
    try {
      const statements = Object.entries(updates).map(([key, value]) => ({
        sql: `UPDATE settings SET value = ?, updated_at = ? WHERE key = ?`,
        params: [value, db.nowISO(), key],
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