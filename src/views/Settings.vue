<script setup>
import { ref, onMounted, computed, watch } from 'vue';
import { useRoute } from 'vue-router';
import { invoke } from '@tauri-apps/api/core';
import { useAuthStore } from '@/stores/auth';
import { useSettingsStore } from '@/stores/settings';
import { useLicenseStore } from '@/stores/license';
import { db } from '@/services/db';
import { audit } from '@/services/audit';
import { getStateCode, DEFAULT_SLIP_HEADER } from '@/services/slip';
import { saveBytesFile } from '@/services/files';
import { toast } from '@/composables/useToast';
import * as crypto from 'crypto-js';
import Modal from '@/components/Modal.vue';
import {
  Settings,
  Building2,
  Users,
  UserPlus,
  UserMinus,
  Lock,
  Eye,
  EyeOff,
  Save,
  Download,
  Upload,
  AlertTriangle,
  Shield,
  Info,
  Trash2,
  Key,
  Database,
} from 'lucide-vue-next';

const route = useRoute();
const authStore = useAuthStore();
const settingsStore = useSettingsStore();
const licenseStore = useLicenseStore();

const activeTab = ref('office');
const isSaving = ref(false);
const isLoading = ref(false);

// Office Settings
const officeSettings = ref({
  state_name: '',
  state_code: '',
  office_name: '',
  office_address_line1: DEFAULT_SLIP_HEADER.office_address_line1,
  office_address_line2: DEFAULT_SLIP_HEADER.office_address_line2,
  office_phone: DEFAULT_SLIP_HEADER.office_phone,
  office_email: DEFAULT_SLIP_HEADER.office_email,
});
const originalStateCode = ref('');
const showStateChangeConfirm = ref(false);
const stateChangeConfirmText = ref('');
const hasActiveLicense = computed(() =>
  licenseStore.state?.type === 'licensed' || licenseStore.state?.type === 'grace'
);
const canEditStateCode = computed(() => !hasActiveLicense.value || authStore.isDirector);

// Issuing Authority Settings
const issuingSettings = ref({
  issuing_authority_name: '',
  signature_image: '',
  print_signature_default: true,
  signaturePreview: '',
});

// Developer Information (editable by Director only)
const devInfo = ref({
  dev_name: '',
  dev_company: '',
  dev_phone: '',
  dev_email: '',
  dev_website: '',
});
const isSavingDevInfo = ref(false);

// User Management
const users = ref([]);
const usersLoading = ref(false);
const usersError = ref(null);
const showAddUserModal = ref(false);
const showResetPasswordModal = ref(false);
const editingUser = ref(null);
const userToReset = ref(null);

const userForm = ref({
  full_name: '',
  username: '',
  password: '',
  role: 'viewer',
  phone: '',
});

// Password Change
const passwordForm = ref({
  current: '',
  new: '',
  confirm: '',
});

// Backup & Restore
const backupStatus = ref('');
const backupError = ref('');
const isBackingUp = ref(false);
const isRestoring = ref(false);
const dbInfo = ref(null);
const restoreFile = ref(null);
const restoreFileInput = ref(null);
const showRestoreConfirm = ref(false);
const showRestartPrompt = ref(false);
const lastSafetyBackupPath = ref('');

const lastBackupAt = computed(() => settingsStore.settings?.last_backup_at || '');
const canRestore = computed(() => authStore.isDirector);

// Developer / Test Data (Director only)
const dummyStatus = ref({
  seeded: false,
  counts: {
    organizations: 0,
    declarants: 0,
    declarations: 0,
    verifications: 0,
    visits: 0,
    activities: 0,
    users: 0,
  },
});
const dummyLoading = ref(false);
const dummyError = ref('');
const isSeeding = ref(false);
const isClearing = ref(false);
const showSeedConfirm = ref(false);
const showSeedSuccessModal = ref(false);
const lastSeedResult = ref(null);
const showClearConfirm = ref(false);
const clearConfirmText = ref('');

const tabs = computed(() => [
  { id: 'office', label: 'Office Settings', icon: Building2 },
  { id: 'issuing', label: 'Issuing Authority', icon: Settings, roles: ['director', 'admin'] },
  { id: 'users', label: 'User Management', icon: Users, roles: ['director', 'admin'] },
  { id: 'security', label: 'Security', icon: Shield, roles: ['director', 'admin'] },
  { id: 'backup', label: 'Backup', icon: Download, roles: ['director', 'admin'] },
  { id: 'license', label: 'License', icon: Key, roles: ['director', 'admin'] },
  { id: 'about', label: 'About', icon: Info },
].filter(t => !t.roles || t.roles.includes(authStore.userRole)));

async function loadData() {
  await settingsStore.loadSettings();
  const s = settingsStore.settings || {};
  officeSettings.value = {
    state_name: s.state_name || '',
    state_code: s.state_code || '',
    office_name: s.office_name || '',
    office_address_line1: s.office_address_line1 || DEFAULT_SLIP_HEADER.office_address_line1,
    office_address_line2: s.office_address_line2 || DEFAULT_SLIP_HEADER.office_address_line2,
    office_phone: s.office_phone || DEFAULT_SLIP_HEADER.office_phone,
    office_email: s.office_email || DEFAULT_SLIP_HEADER.office_email,
  };
  
  // Derive state_code from state_name if empty
  if (!officeSettings.value.state_code && officeSettings.value.state_name) {
    officeSettings.value.state_code = getStateCode(officeSettings.value.state_name);
    await settingsStore.updateSetting('state_code', officeSettings.value.state_code);
  }
  originalStateCode.value = String(officeSettings.value.state_code || '').trim().toUpperCase();

  issuingSettings.value = {
    issuing_authority_name: s.issuing_authority_name || '',
    signature_image: s.signature_image || '',
    print_signature_default: s.print_signature_default === '1',
    signaturePreview: s.signature_image || '',
  };
  devInfo.value = {
    dev_name: s.dev_name || '',
    dev_company: s.dev_company || '',
    dev_phone: s.dev_phone || '',
    dev_email: s.dev_email || '',
    dev_website: s.dev_website || '',
  };
  await loadUsers();
  await loadDbInfo();
  if (authStore.isDirector) {
    await loadDummyStatus();
  }
}

async function loadDummyStatus() {
  dummyLoading.value = true;
  dummyError.value = '';
  try {
    dummyStatus.value = await invoke('get_dummy_data_status');
  } catch (err) {
    console.error('Failed to load dummy data status:', err);
    dummyError.value = String(err?.message || err);
  } finally {
    dummyLoading.value = false;
  }
}

async function executeSeedDummy() {
  if (isSeeding.value) return;
  isSeeding.value = true;
  dummyError.value = '';
  try {
    const res = await invoke('seed_dummy_data', {
      input: {
        user_id: authStore.user?.id || null,
        user_name: authStore.user?.full_name || 'Director',
        user_role: authStore.userRole,
      },
    });
    lastSeedResult.value = res;
    showSeedConfirm.value = false;
    showSeedSuccessModal.value = true;
    toast.success(`Seeded ${res.counts.organizations} orgs, ${res.counts.declarants} declarants, ${res.counts.declarations} declarations, ${res.counts.users} test users.`);
    await loadDummyStatus();
    await loadUsers();
  } catch (err) {
    console.error('Seed dummy data failed:', err);
    dummyError.value = String(err?.message || err);
    showSeedConfirm.value = false;
    toast.error(dummyError.value);
  } finally {
    isSeeding.value = false;
  }
}

async function executeClearDummy() {
  if (isClearing.value || clearConfirmText.value.trim() !== 'CLEAR') return;
  isClearing.value = true;
  dummyError.value = '';
  try {
    const res = await invoke('clear_dummy_data', {
      input: {
        user_id: authStore.user?.id || null,
        user_name: authStore.user?.full_name || 'Director',
        user_role: authStore.userRole,
      },
    });
    showClearConfirm.value = false;
    clearConfirmText.value = '';
    lastSeedResult.value = null;
    toast.success(`Cleared dummy data (${res.deleted.organizations} orgs, ${res.deleted.declarants} declarants, ${res.deleted.declarations} declarations, ${res.deleted.users} users).`);
    await loadDummyStatus();
    await loadUsers();
  } catch (err) {
    console.error('Clear dummy data failed:', err);
    dummyError.value = String(err?.message || err);
    toast.error('Failed to clear dummy data: ' + dummyError.value);
  } finally {
    isClearing.value = false;
  }
}

async function loadDbInfo() {
  try {
    dbInfo.value = await invoke('get_db_info');
  } catch (err) {
    console.error('Failed to load DB info:', err);
  }
}

async function loadUsers() {
  usersLoading.value = true;
  usersError.value = null;
  try {
    const rows = await db.select(
      `SELECT id, full_name, username, role, phone, is_active, last_login_at, created_at FROM users ORDER BY created_at DESC`
    );
    users.value = rows;
  } catch (error) {
    console.error('Failed to load users:', error);
    usersError.value = String(error?.message || error);
    users.value = [];
  } finally {
    usersLoading.value = false;
  }
}

watch(() => activeTab.value, (newTab) => {
  if (newTab === 'users') {
    loadUsers();
  } else if (newTab === 'developer' && authStore.isDirector) {
    loadDummyStatus();
  }
});

async function saveOfficeSettings() {
  const nextCode = String(officeSettings.value.state_code || '').trim().toUpperCase();
  officeSettings.value.state_code = nextCode;

  if (hasActiveLicense.value && nextCode !== originalStateCode.value) {
    if (!authStore.isDirector) {
      toast.error('Only the Director can change State Code while an active license exists.');
      officeSettings.value.state_code = originalStateCode.value;
      return;
    }
    stateChangeConfirmText.value = '';
    showStateChangeConfirm.value = true;
    return;
  }

  await commitOfficeSettings();
}

async function confirmStateCodeChange() {
  const expected = String(officeSettings.value.state_code || '').trim().toUpperCase();
  if (stateChangeConfirmText.value.trim().toUpperCase() !== expected) {
    toast.error(`Please type ${expected} to confirm.`);
    return;
  }
  showStateChangeConfirm.value = false;
  stateChangeConfirmText.value = '';
  await commitOfficeSettings();
}

async function commitOfficeSettings() {
  isSaving.value = true;
  try {
    const cleanCode = String(officeSettings.value.state_code || '').trim().toUpperCase();
    officeSettings.value.state_code = cleanCode;
    const success = await settingsStore.updateMultiple({
      state_name: officeSettings.value.state_name,
      state_code: cleanCode,
      office_name: officeSettings.value.office_name,
      office_address_line1: officeSettings.value.office_address_line1,
      office_address_line2: officeSettings.value.office_address_line2,
      office_phone: officeSettings.value.office_phone,
      office_email: officeSettings.value.office_email,
    });
    if (success) {
      originalStateCode.value = cleanCode;
      await audit.update('settings', 'office', officeSettings.value);
      await licenseStore.refresh();
      if (licenseStore.state?.stateMismatch) {
        toast.error('State code updated. Active license is now invalid due to state mismatch.');
      } else {
        toast.success('Office settings saved successfully');
      }
    } else {
      toast.error('Failed to save office settings');
    }
  } catch (error) {
    console.error('Failed to save settings:', error);
    toast.error('Failed to save settings: ' + String(error?.message || error));
  } finally {
    isSaving.value = false;
  }
}

async function saveIssuingSettings() {
  isSaving.value = true;
  try {
    const success = await settingsStore.updateMultiple({
      issuing_authority_name: issuingSettings.value.issuing_authority_name,
      signature_image: issuingSettings.value.signature_image,
      print_signature_default: issuingSettings.value.print_signature_default ? '1' : '0',
    });
    if (success) {
      await audit.update('settings', 'issuing_authority', issuingSettings.value);
      toast.success('Issuing Authority settings saved successfully');
    } else {
      toast.error('Failed to save Issuing Authority settings');
    }
  } catch (error) {
    console.error('Failed to save issuing authority settings:', error);
    toast.error('Failed to save settings: ' + String(error?.message || error));
  } finally {
    isSaving.value = false;
  }
}

async function saveDeveloperInfo() {
  if (!authStore.isDirector) {
    toast.error('Only the Director can update Developer Information.');
    return;
  }
  isSavingDevInfo.value = true;
  try {
    const clean = {
      dev_name: String(devInfo.value.dev_name || '').trim(),
      dev_company: String(devInfo.value.dev_company || '').trim(),
      dev_phone: String(devInfo.value.dev_phone || '').trim(),
      dev_email: String(devInfo.value.dev_email || '').trim(),
      dev_website: String(devInfo.value.dev_website || '').trim(),
    };
    const ok = await settingsStore.updateMultiple(clean);
    if (ok) {
      await audit.update('settings', 'developer_info', clean);
      toast.success('Developer information saved');
    } else {
      toast.error('Failed to save developer information');
    }
  } catch (err) {
    toast.error('Failed to save developer information: ' + String(err?.message || err));
  } finally {
    isSavingDevInfo.value = false;
  }
}

function handleSignatureUpload(event) {
  const file = event.target.files[0];
  if (!file) return;
  
  if (!['image/png', 'image/jpeg'].includes(file.type)) {
    toast.error('Only PNG and JPG images are allowed');
    return;
  }
  
  if (file.size > 2 * 1024 * 1024) {
    toast.error('Image must be less than 2MB');
    return;
  }
  
  // Resize via canvas to max 600px wide
  const img = new Image();
  img.onload = () => {
    const maxWidth = 600;
    let width = img.width;
    let height = img.height;
    
    if (width > maxWidth) {
      height = (height * maxWidth) / width;
      width = maxWidth;
    }
    
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, width, height);
    
    issuingSettings.value.signature_image = canvas.toDataURL('image/png');
    issuingSettings.value.signaturePreview = issuingSettings.value.signature_image;
  };
  const reader = new FileReader();
  reader.onload = (ev) => {
    img.src = String(ev.target?.result || '');
  };
  reader.readAsDataURL(file);
}

function removeSignature() {
  issuingSettings.value.signature_image = '';
  issuingSettings.value.signaturePreview = '';
}

function openAddUserModal() {
  userForm.value = {
    full_name: '',
    username: '',
    password: '',
    role: 'viewer',
    phone: '',
  };
  editingUser.value = null;
  showAddUserModal.value = true;
}

function openEditUserModal(user) {
  editingUser.value = user;
  userForm.value = {
    full_name: user.full_name,
    username: user.username,
    password: '',
    role: user.role,
    phone: user.phone || '',
  };
  showAddUserModal.value = true;
}

async function saveUser() {
  if (!userForm.value.full_name || !userForm.value.username || (!editingUser.value && !userForm.value.password)) {
    toast.warning('Please fill in all required fields');
    return;
  }

  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const hashedPassword = userForm.value.password ? crypto.SHA256(userForm.value.password).toString(crypto.enc.Hex) : null;

  try {
    if (editingUser.value) {
      // Update user
      const params = [
        userForm.value.full_name,
        userForm.value.role,
        userForm.value.phone,
        now,
        editingUser.value.id,
      ];

      let sql = `UPDATE users SET full_name = ?, role = ?, phone = ?, updated_at = ?`;
      if (hashedPassword) {
        sql += `, password_hash = ?`;
        params.splice(3, 0, hashedPassword);
      }
      sql += ` WHERE id = ?`;

      await db.execute(sql, params);
      await audit.update('user', editingUser.value.id, userForm.value);
    } else {
      // Create user
      const id = globalThis.crypto.randomUUID();
      await db.execute(
        `INSERT INTO users (id, full_name, username, password_hash, role, phone, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [id, userForm.value.full_name, userForm.value.username, hashedPassword, userForm.value.role, userForm.value.phone, now, now]
      );
      await audit.create('user', id, userForm.value);
    }

    showAddUserModal.value = false;
    toast.success(editingUser.value ? 'User updated successfully' : 'User created successfully');
    userForm.value = { full_name: '', username: '', password: '', role: 'viewer', phone: '' };
    editingUser.value = null;
    await loadUsers();
  } catch (error) {
    console.error('Failed to save user:', error);
    if (error.message?.includes('UNIQUE constraint failed')) {
      toast.error('Username already exists');
    } else {
      toast.error('Failed to save user: ' + String(error?.message || error));
    }
  }
}

function confirmResetPassword(userId) {
  userToReset.value = userId;
  showResetPasswordModal.value = true;
}

async function resetUserPassword() {
  if (!userToReset.value || !userForm.value.password) return;

  try {
    const result = await authStore.resetUserPassword(userToReset.value, userForm.value.password);
    if (result.success) {
      toast.success('Password reset successfully');
      showResetPasswordModal.value = false;
      userForm.value.password = '';
      userToReset.value = null;
    } else {
      toast.error('Failed to reset password: ' + (result.error || 'Unknown error'));
    }
  } catch (error) {
    console.error('Failed to reset password:', error);
    toast.error('Failed to reset password: ' + String(error?.message || error));
  }
}

async function toggleUserActive(user) {
  try {
    const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
    await db.execute(
      `UPDATE users SET is_active = ?, updated_at = ? WHERE id = ?`,
      [user.is_active ? 0 : 1, now, user.id]
    );
    await audit.update('user', user.id, { is_active: user.is_active ? 0 : 1 });
    toast.success(user.is_active ? 'User deactivated' : 'User activated');
    await loadUsers();
  } catch (error) {
    console.error('Failed to toggle user:', error);
    toast.error('Failed to update user status: ' + String(error?.message || error));
  }
}

async function changePassword() {
  if (!passwordForm.value.current || !passwordForm.value.new || !passwordForm.value.confirm) {
    toast.warning('Please fill in all fields');
    return;
  }
  if (passwordForm.value.new !== passwordForm.value.confirm) {
    toast.error('New passwords do not match');
    return;
  }
  if (passwordForm.value.new.length < 6) {
    toast.warning('Password must be at least 6 characters');
    return;
  }

  try {
    const result = await authStore.changePassword(passwordForm.value.current, passwordForm.value.new);
    if (result.success) {
      toast.success('Password changed successfully');
      passwordForm.value = { current: '', new: '', confirm: '' };
    } else {
      toast.error(result.error || 'Failed to change password');
    }
  } catch (error) {
    console.error('Failed to change password:', error);
    toast.error('Failed to change password: ' + String(error?.message || error));
  }
}

async function backupDatabase() {
  isBackingUp.value = true;
  backupError.value = '';
  backupStatus.value = 'Flushing database and creating backup...';
  try {
    // Checkpoint WAL before copying DB file
    try {
      await db.execute('PRAGMA wal_checkpoint(TRUNCATE)', []);
    } catch {
      // ignore if not in WAL mode
    }

    const result = await invoke('create_database_backup');
    const saved = await saveBytesFile(result.bytes, result.filename);

    const now = db.nowISO();
    await db.execute(
      `INSERT INTO settings (key, value) VALUES ('last_backup_at', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [now]
    );
    await settingsStore.loadSettings();
    await audit.create('backup', result.filename, { saved_path: saved.saved_path, size_bytes: result.size_bytes });

    backupStatus.value = `Backup saved (${(result.size_bytes / 1024).toFixed(1)} KB): ${saved.saved_path}`;
  } catch (error) {
    console.error('Backup failed:', error);
    backupError.value = String(error?.message || error);
    backupStatus.value = '';
    toast.error('Backup failed: ' + backupError.value);
  } finally {
    isBackingUp.value = false;
  }
}

function handleRestoreFileSelect(event) {
  const file = event.target?.files?.[0];
  if (!file) return;
  restoreFile.value = file;
  showRestoreConfirm.value = true;
}

async function executeRestore() {
  if (!restoreFile.value || !canRestore.value) return;
  isRestoring.value = true;
  backupError.value = '';
  try {
    const buffer = await restoreFile.value.arrayBuffer();
    const bytes = Array.from(new Uint8Array(buffer));
    const result = await invoke('restore_database_backup', { bytes });
    lastSafetyBackupPath.value = result.safety_backup_path;
    showRestoreConfirm.value = false;
    restoreFile.value = null;
    if (restoreFileInput.value) restoreFileInput.value.value = '';
    toast.success('Backup staged. Restarting application to apply restore...');
    showRestartPrompt.value = true;
    setTimeout(() => {
      restartApplication();
    }, 800);
  } catch (error) {
    console.error('Restore failed:', error);
    backupError.value = String(error?.message || error);
    showRestoreConfirm.value = false;
    toast.error('Restore failed: ' + backupError.value);
  } finally {
    isRestoring.value = false;
  }
}

async function restartApplication() {
  try {
    await invoke('restart_app');
  } catch (err) {
    toast.info('Please close and reopen the application manually to load the restored database.');
  }
}

onMounted(() => {
  if (route.query.tab && typeof route.query.tab === 'string') {
    activeTab.value = route.query.tab;
  }
  loadData();
});
</script>

<template>
  <div class="p-6 space-y-6">
    <!-- Header -->
    <div>
      <h1 class="text-2xl font-bold text-text-primary">Settings</h1>
      <p class="text-text-secondary mt-1">Configure office details, manage users, and system preferences</p>
    </div>

    <!-- Tabs -->
    <div class="card">
      <div class="border-b border-border">
        <nav class="flex gap-1 p-1" aria-label="Settings tabs">
          <button
            @click="activeTab = 'office'"
            :class="[
              'flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium transition-colors',
              activeTab === 'office'
                ? 'bg-primary text-white'
                : 'text-text-secondary hover:text-text-primary hover:bg-gray-100',
            ]"
          >
            <Building2 class="w-4 h-4" />
            Office Settings
          </button>
          <button
            v-if="authStore.userRole === 'director' || authStore.userRole === 'admin'"
            @click="activeTab = 'issuing'"
            :class="[
              'flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium transition-colors',
              activeTab === 'issuing'
                ? 'bg-primary text-white'
                : 'text-text-secondary hover:text-text-primary hover:bg-gray-100',
            ]"
          >
            <Settings class="w-4 h-4" />
            Issuing Authority
          </button>
          <button
            v-if="authStore.userRole === 'director' || authStore.userRole === 'admin'"
            @click="activeTab = 'users'"
            :class="[
              'flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium transition-colors',
              activeTab === 'users'
                ? 'bg-primary text-white'
                : 'text-text-secondary hover:text-text-primary hover:bg-gray-100',
            ]"
          >
            <Users class="w-4 h-4" />
            User Management
          </button>
          <button
            v-if="authStore.userRole === 'director' || authStore.userRole === 'admin'"
            @click="activeTab = 'security'"
            :class="[
              'flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium transition-colors',
              activeTab === 'security'
                ? 'bg-primary text-white'
                : 'text-text-secondary hover:text-text-primary hover:bg-gray-100',
            ]"
          >
            <Shield class="w-4 h-4" />
            Security
          </button>
          <button
            v-if="authStore.userRole === 'director' || authStore.userRole === 'admin'"
            @click="activeTab = 'backup'"
            :class="[
              'flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium transition-colors',
              activeTab === 'backup'
                ? 'bg-primary text-white'
                : 'text-text-secondary hover:text-text-primary hover:bg-gray-100',
            ]"
          >
            <Download class="w-4 h-4" />
            Backup
          </button>
          <button
            v-if="authStore.userRole === 'director' || authStore.userRole === 'admin'"
            @click="activeTab = 'license'"
            :class="[
              'flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium transition-colors',
              activeTab === 'license'
                ? 'bg-primary text-white'
                : 'text-text-secondary hover:text-text-primary hover:bg-gray-100',
            ]"
          >
            <Key class="w-4 h-4" />
            License
          </button>
          <button
            v-if="authStore.isDirector"
            @click="activeTab = 'developer'"
            :class="[
              'flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium transition-colors',
              activeTab === 'developer'
                ? 'bg-primary text-white'
                : 'text-text-secondary hover:text-text-primary hover:bg-gray-100',
            ]"
          >
            <Database class="w-4 h-4" />
            Developer / Test Data
          </button>
          <button
            @click="activeTab = 'about'"
            :class="[
              'flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium transition-colors',
              activeTab === 'about'
                ? 'bg-primary text-white'
                : 'text-text-secondary hover:text-text-primary hover:bg-gray-100',
            ]"
          >
            <Info class="w-4 h-4" />
            About
          </button>
        </nav>
      </div>

      <!-- Office Settings Tab -->
      <div v-if="activeTab === 'office'" class="p-6 space-y-6">
        <h2 class="text-lg font-semibold text-text-primary">Office Information</h2>
        <p class="text-text-secondary">These details appear on acknowledgement slips and reports.</p>

        <form @submit.prevent="saveOfficeSettings" class="space-y-4 max-w-2xl">
          <div>
            <label class="label-field">State Name *</label>
            <input v-model="officeSettings.state_name" type="text" class="input-field" required placeholder="e.g. Lagos State" />
          </div>
          <div>
            <label class="label-field">State Code *</label>
            <input
              v-model="officeSettings.state_code"
              type="text"
              class="input-field"
              :disabled="!canEditStateCode"
              required
              placeholder="e.g. LAG (3 letters)"
              maxlength="3"
              style="text-transform: uppercase"
            />
            <p v-if="!canEditStateCode" class="text-xs text-amber-700 mt-1">
              Only the Director can change State Code while an active license exists.
            </p>
            <p v-else class="text-xs text-text-secondary mt-1">3-letter code for reference format (auto-derived from State Name if empty)</p>
          </div>
          <div>
            <label class="label-field">Office Name *</label>
            <input v-model="officeSettings.office_name" type="text" class="input-field" required placeholder="e.g. Code of Conduct Bureau, Lagos State Office" />
          </div>
          <div class="pt-2 border-t border-border">
            <h3 class="text-sm font-semibold text-text-primary mb-3">Acknowledgement Slip Header Details</h3>
            <div class="space-y-3">
              <div>
                <label class="label-field">Address Line 1</label>
                <input v-model="officeSettings.office_address_line1" type="text" class="input-field" placeholder="FEDERAL SECRETARIAT COMPLEX" />
              </div>
              <div>
                <label class="label-field">Address Line 2</label>
                <input v-model="officeSettings.office_address_line2" type="text" class="input-field" placeholder="P.M.B. 155, ABUJA F.C.T." />
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label class="label-field">Telephone</label>
                  <input v-model="officeSettings.office_phone" type="text" class="input-field" placeholder="+234 (0) 708 374 2283" />
                </div>
                <div>
                  <label class="label-field">E-mail</label>
                  <input v-model="officeSettings.office_email" type="email" class="input-field" placeholder="chairmanccb@ccb.gov.ng" />
                </div>
              </div>
            </div>
          </div>

          <div class="flex justify-end pt-4 border-t border-border">
            <button type="submit" :disabled="isSaving" class="btn-primary flex items-center gap-2">
              <Save class="w-4 h-4" />
              {{ isSaving ? 'Saving...' : 'Save Settings' }}
            </button>
          </div>
        </form>
      </div>

      <!-- Issuing Authority Tab -->
      <div v-if="activeTab === 'issuing'" class="p-6 space-y-6">
        <h2 class="text-lg font-semibold text-text-primary">Issuing Authority</h2>
        <p class="text-text-secondary">Configure the issuing authority details printed on acknowledgement slips.</p>

        <form @submit.prevent="saveIssuingSettings" class="space-y-6 max-w-2xl">
          <div class="card p-6 space-y-6">
            <h3 class="font-medium text-text-primary flex items-center gap-2">
              <Settings class="w-5 h-5" />
              Authority Details
            </h3>

            <div>
              <label class="label-field">Name *</label>
              <input v-model="issuingSettings.issuing_authority_name" type="text" class="input-field" required placeholder="e.g. Dr. John Doe" />
            </div>

            <div>
              <label class="label-field">Signature</label>
              <div class="flex items-center gap-4">
                <input type="file" @change="handleSignatureUpload" accept="image/png,image/jpeg" class="sr-only" id="signature-upload" ref="signatureInput" />
                <button
                  type="button"
                  @click="$refs.signatureInput?.click()"
                  :disabled="isSaving"
                  class="btn-secondary flex items-center gap-2"
                >
                  <Upload class="w-4 h-4" />
                  {{ issuingSettings.signature_image ? 'Change Signature' : 'Upload Signature' }}
                </button>
                <button
                  v-if="issuingSettings.signature_image"
                  type="button"
                  @click="removeSignature"
                  :disabled="isSaving"
                  class="btn-ghost text-red-600 hover:text-red-700 flex items-center gap-2"
                >
                  <Trash2 class="w-4 h-4" />
                  Remove
                </button>
              </div>
              <p class="text-xs text-text-secondary mt-1">PNG or JPG, max 2MB. Auto-resized to 600px wide.</p>

              <div v-if="issuingSettings.signaturePreview" class="mt-3">
                <p class="text-xs font-medium text-text-secondary mb-2">Preview:</p>
                <img :src="issuingSettings.signaturePreview" alt="Signature preview" class="max-h-20 border border-border rounded p-1 bg-white" />
              </div>
            </div>

            <div class="flex items-center gap-3">
              <input
                type="checkbox"
                v-model="issuingSettings.print_signature_default"
                id="print-signature"
                class="w-4 h-4 rounded border-border text-primary focus:ring-primary"
              />
              <label for="print-signature" class="text-sm text-text-primary cursor-pointer">
                Include saved signature on printed slips by default
              </label>
            </div>
          </div>

          <div class="flex justify-end pt-4 border-t border-border">
            <button type="submit" :disabled="isSaving" class="btn-primary flex items-center gap-2">
              <Save class="w-4 h-4" />
              {{ isSaving ? 'Saving...' : 'Save Settings' }}
            </button>
          </div>
        </form>
      </div>

      <!-- User Management Tab -->
      <div v-if="activeTab === 'users'" class="p-6 space-y-6">
        <div class="flex items-center justify-between">
          <h2 class="text-lg font-semibold text-text-primary">User Management</h2>
          <button @click="openAddUserModal" class="btn-primary flex items-center gap-2">
            <UserPlus class="w-4 h-4" />
            Add User
          </button>
        </div>

        <!-- Error state -->
        <div v-if="usersError" class="p-4 bg-red-50 border border-red-200 rounded-lg text-red-700">
          <div class="flex items-center gap-2">
            <AlertTriangle class="w-5 h-5 flex-shrink-0" />
            <span>Failed to load users: {{ usersError }}</span>
          </div>
          <button @click="loadUsers" class="mt-2 btn-secondary btn-sm">Retry</button>
        </div>

        <div v-else class="overflow-x-auto">
          <!-- Loading state -->
          <div v-if="usersLoading" class="text-center py-8">
            <div class="inline-flex items-center gap-2 text-text-secondary">
              <div class="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              <span>Loading users...</span>
            </div>
          </div>

          <!-- Empty state -->
          <div v-else-if="users.length === 0" class="text-center py-8">
            <Users class="w-12 h-12 mx-auto text-gray-300 mb-2" />
            <p class="text-text-secondary">No users found</p>
          </div>

          <!-- Table -->
          <table v-else class="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Username</th>
                <th>Role</th>
                <th>Phone</th>
                <th>Status</th>
                <th>Last Login</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="user in users" :key="user.id">
                <td class="font-medium">{{ user.full_name }}</td>
                <td>{{ user.username }}</td>
                <td>
                  <span class="px-2 py-0.5 rounded text-xs font-medium"
                    :class="user.role === 'director' ? 'bg-purple-100 text-purple-700' :
                           user.role === 'admin' ? 'bg-blue-100 text-blue-700' :
                           user.role === 'registry' ? 'bg-green-100 text-green-700' :
                           user.role === 'verification' ? 'bg-amber-100 text-amber-700' :
                           'bg-gray-100 text-gray-700'">
                    {{ user.role }}
                  </span>
                </td>
                <td>{{ user.phone || '—' }}</td>
                <td>
                  <span class="flex items-center gap-1.5">
                    <span :class="user.is_active ? 'w-2 h-2 rounded-full bg-green-500' : 'w-2 h-2 rounded-full bg-red-500'" />
                    {{ user.is_active ? 'Active' : 'Inactive' }}
                  </span>
                </td>
                <td>{{ user.last_login_at ? new Date(user.last_login_at).toLocaleDateString('en-GB') : 'Never' }}</td>
                <td>
                  <div class="flex items-center gap-1">
                    <button @click="openEditUserModal(user)" class="btn-ghost p-1.5 text-text-secondary hover:text-blue-600" title="Edit">
                      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg>
                    </button>
                    <button @click="confirmResetPassword(user.id)" class="btn-ghost p-1.5 text-text-secondary hover:text-amber-600" title="Reset Password">
                      <Lock class="w-4 h-4" />
                    </button>
                    <button @click="toggleUserActive(user)" class="btn-ghost p-1.5" :class="user.is_active ? 'text-text-secondary hover:text-red-600' : 'text-text-secondary hover:text-green-600'" :title="user.is_active ? 'Deactivate' : 'Activate'">
                      <UserMinus class="w-4 h-4" />
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Add/Edit User Modal -->
        <Modal v-model="showAddUserModal" :title="editingUser ? 'Edit User' : 'Add User'" size="md">
          <form @submit.prevent="saveUser" id="user-form" class="space-y-4">
            <div>
              <label class="label-field">Full Name *</label>
              <input v-model="userForm.full_name" type="text" class="input-field" required />
            </div>
            <div>
              <label class="label-field">Username *</label>
              <input v-model="userForm.username" type="text" class="input-field" required :readonly="!!editingUser" />
              <p v-if="editingUser" class="text-xs text-text-secondary mt-1">Username cannot be changed</p>
            </div>
            <div>
              <label class="label-field">{{ editingUser ? 'New Password (leave blank to keep current)' : 'Password' }} *</label>
              <input v-model="userForm.password" type="password" class="input-field" :required="!editingUser" autocomplete="new-password" />
            </div>
            <div>
              <label class="label-field">Role *</label>
              <select v-model="userForm.role" class="input-field" required>
                <option value="director">Director</option>
                <option value="admin">Admin</option>
                <option value="registry">Registry Officer</option>
                <option value="verification">Verification Officer</option>
                <option value="viewer">Viewer (Read-only)</option>
              </select>
            </div>
            <div>
              <label class="label-field">Phone</label>
              <input v-model="userForm.phone" type="tel" class="input-field" placeholder="+234..." />
            </div>
          </form>

          <template #footer>
            <button type="button" @click="showAddUserModal = false; editingUser = null" class="btn-secondary">Cancel</button>
            <button type="submit" form="user-form" class="btn-primary">{{ editingUser ? 'Update' : 'Create' }} User</button>
          </template>
        </Modal>

        <!-- Reset Password Modal -->
        <Modal v-model="showResetPasswordModal" title="Reset User Password" size="md">
          <form @submit.prevent="resetUserPassword" id="reset-form" class="space-y-4">
            <p class="text-text-secondary">Enter a new password for the selected user.</p>
            <div class="mt-4">
              <label class="label-field">New Password *</label>
              <input v-model="userForm.password" type="password" class="input-field" required autocomplete="new-password" minlength="6" />
              <p class="text-xs text-text-secondary mt-1">Minimum 6 characters</p>
            </div>
          </form>

          <template #footer>
            <button @click="showResetPasswordModal = false; userToReset = null" class="btn-secondary">Cancel</button>
            <button type="submit" form="reset-form" class="btn-primary">Reset Password</button>
          </template>
        </Modal>
      </div>

      <!-- Security Tab -->
      <div v-if="activeTab === 'security'" class="p-6 space-y-6">
        <h2 class="text-lg font-semibold text-text-primary">Security Settings</h2>

        <div class="card p-6 max-w-md">
          <h3 class="font-medium text-text-primary mb-4 flex items-center gap-2">
            <Lock class="w-5 h-5" />
            Change Password
          </h3>
          <form @submit.prevent="changePassword" class="space-y-4">
            <div>
              <label class="label-field">Current Password</label>
              <input v-model="passwordForm.current" type="password" class="input-field" required autocomplete="current-password" />
            </div>
            <div>
              <label class="label-field">New Password</label>
              <input v-model="passwordForm.new" type="password" class="input-field" required autocomplete="new-password" minlength="6" />
            </div>
            <div>
              <label class="label-field">Confirm New Password</label>
              <input v-model="passwordForm.confirm" type="password" class="input-field" required autocomplete="new-password" />
            </div>
            <button type="submit" class="btn-primary">Change Password</button>
          </form>
        </div>

        <div class="card p-6 max-w-md mt-4">
          <h3 class="font-medium text-text-primary mb-4 flex items-center gap-2">
            <AlertTriangle class="w-5 h-5" />
            Password Policy
          </h3>
          <ul class="space-y-2 text-sm text-text-secondary">
            <li class="flex items-center gap-2"><span class="w-5 h-5 rounded-full border border-border flex items-center justify-center text-green-600 text-xs">✓</span> Minimum 6 characters</li>
            <li class="flex items-center gap-2"><span class="w-5 h-5 rounded-full border border-border flex items-center justify-center text-green-600 text-xs">✓</span> SHA-256 hashing (Phase 1)</li>
            <li class="flex items-center gap-2"><span class="w-5 h-5 rounded-full border border-border flex items-center justify-center text-amber-600 text-xs">!</span> bcrypt/Argon2 planned for Phase 2</li>
            <li class="flex items-center gap-2"><span class="w-5 h-5 rounded-full border border-border flex items-center justify-center text-amber-600 text-xs">!</span> Password expiry policy planned for Phase 2</li>
            <li class="flex items-center gap-2"><span class="w-5 h-5 rounded-full border border-border flex items-center justify-center text-amber-600 text-xs">!</span> Two-factor authentication planned for Phase 2</li>
          </ul>
        </div>
      </div>

      <!-- Backup & Restore Tab -->
      <div v-if="activeTab === 'backup'" class="p-6 space-y-6">
        <h2 class="text-lg font-semibold text-text-primary">Database Backup & Restore</h2>
        <p class="text-text-secondary">Back up your local SQLite database or restore from a previous backup file. Works 100% offline.</p>

        <div v-if="backupError" class="p-4 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm flex items-center gap-2">
          <AlertTriangle class="w-5 h-5 flex-shrink-0" />
          <span>{{ backupError }}</span>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <!-- Backup Card -->
          <div class="card p-6 space-y-4">
            <h3 class="font-semibold text-text-primary flex items-center gap-2">
              <Download class="w-5 h-5 text-primary" />
              Backup Database
            </h3>
            <div class="text-sm space-y-1 bg-gray-50 p-3 rounded-lg">
              <div class="flex justify-between">
                <span class="text-text-secondary">Last Backup:</span>
                <span class="font-medium">{{ lastBackupAt ? new Date(lastBackupAt.replace(' ', 'T')).toLocaleString('en-GB') : 'Never' }}</span>
              </div>
              <div v-if="dbInfo" class="flex justify-between">
                <span class="text-text-secondary">Database Size:</span>
                <span class="font-medium">{{ (dbInfo.size_bytes / 1024).toFixed(1) }} KB</span>
              </div>
              <div v-if="dbInfo" class="text-xs text-text-secondary pt-1 break-all">
                Location: <code>{{ dbInfo.db_path }}</code>
              </div>
            </div>
            <button
              @click="backupDatabase"
              :disabled="isBackingUp"
              class="btn-primary w-full flex items-center justify-center gap-2"
            >
              <Download class="w-4 h-4" />
              {{ isBackingUp ? 'Creating Backup...' : 'Backup Now' }}
            </button>
            <p v-if="backupStatus" class="text-xs text-green-700 break-all">{{ backupStatus }}</p>
            <p class="text-xs text-text-secondary">
              Creates a timestamped copy in the local backups folder AND downloads a <code>.db</code> file you can copy to an external drive.
            </p>
          </div>

          <!-- Restore Card (Director only) -->
          <div class="card p-6 space-y-4">
            <h3 class="font-semibold text-text-primary flex items-center gap-2">
              <Upload class="w-5 h-5 text-amber-600" />
              Restore from Backup
            </h3>
            <div v-if="!canRestore" class="p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800">
              Only the <strong>Director</strong> role can restore the database from a backup file.
            </div>
            <template v-else>
              <p class="text-sm text-text-secondary">
                Select a previously exported <code>.db</code> backup file. <strong>Restore will restart the application</strong> to safely swap the database before it opens. An automatic safety backup of your current database is saved first.
              </p>
              <input
                ref="restoreFileInput"
                type="file"
                accept=".db,.sqlite,.sqlite3"
                class="hidden"
                @change="handleRestoreFileSelect"
              />
              <button
                type="button"
                @click="restoreFileInput?.click()"
                :disabled="isRestoring"
                class="btn-secondary w-full flex items-center justify-center gap-2"
              >
                <Upload class="w-4 h-4" />
                {{ isRestoring ? 'Restoring...' : 'Select Backup File to Restore' }}
              </button>
            </template>
          </div>
        </div>

        <!-- Restore Confirmation Modal -->
        <Modal v-model="showRestoreConfirm" title="Confirm Database Restore" size="md">
          <div class="space-y-3 text-sm text-text-secondary">
            <p>
              Are you sure you want to restore the database from
              <strong class="text-text-primary">{{ restoreFile?.name }}</strong>?
            </p>
            <div class="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-800">
              <strong>Restore will restart the app.</strong> The backup is staged and applied cleanly on startup before the database opens. An automatic safety backup of your current database will be saved first.
            </div>
          </div>
          <template #footer>
            <button type="button" @click="showRestoreConfirm = false; restoreFile = null" class="btn-secondary">Cancel</button>
            <button type="button" @click="executeRestore" :disabled="isRestoring" class="btn-danger">
              {{ isRestoring ? 'Staging Restore...' : 'Restore & Restart App' }}
            </button>
          </template>
        </Modal>

        <!-- Restart Required Modal -->
        <Modal v-model="showRestartPrompt" title="Applying Restore — Restarting" size="md">
          <div class="space-y-3 text-sm text-text-secondary">
            <p class="text-green-800 font-medium">Backup staged successfully. Restarting application...</p>
            <p v-if="lastSafetyBackupPath" class="text-xs break-all">
              Safety backup saved to: <code>{{ lastSafetyBackupPath }}</code>
            </p>
            <p>If the app does not restart automatically, click Restart Now below.</p>
          </div>
          <template #footer>
            <button type="button" @click="restartApplication" class="btn-primary">Restart Now</button>
          </template>
        </Modal>
      </div>

      <!-- License Tab -->
      <div v-if="activeTab === 'license'" class="p-6 space-y-6">
        <div class="card p-6 max-w-3xl">
          <div class="flex items-center gap-2 mb-4">
            <Key class="w-5 h-5 text-primary" />
            <h2 class="text-lg font-semibold text-text-primary">License & Activation</h2>
          </div>
          <p class="text-text-secondary mb-6">Manage your CCB State Office license. Click below to open the License page.</p>
          <button
            @click="$router.push('/license')"
            class="btn-primary flex items-center gap-2"
          >
            <Key class="w-4 h-4" />
            Open License Page
          </button>
        </div>
      </div>

      <!-- Developer / Test Data Tab (Director only) -->
      <div v-if="activeTab === 'developer' && authStore.isDirector" class="p-6 space-y-6">
        <div>
          <h2 class="text-lg font-semibold text-text-primary">Developer / Test Data</h2>
          <p class="text-text-secondary mt-1">
            Seed realistic offline test data (18 MDAs, 120 declarants, 90 declarations, 25 verifications, 12 visits, 15 activities, 5 role test users) and remove it cleanly without touching real records, settings, license, or the admin account.
          </p>
        </div>

        <div v-if="dummyError" class="p-4 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm flex items-center gap-2">
          <AlertTriangle class="w-5 h-5 flex-shrink-0" />
          <span>{{ dummyError }}</span>
        </div>

        <!-- Status & Counts -->
        <div class="card p-5 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-2">
              <Database class="w-5 h-5 text-primary" />
              <span class="font-semibold text-text-primary">Dummy Data Status:</span>
              <span
                class="px-2.5 py-0.5 rounded-full text-xs font-semibold"
                :class="dummyStatus.seeded ? 'bg-amber-100 text-amber-800' : 'bg-gray-100 text-gray-700'"
              >
                {{ dummyStatus.seeded ? 'Seeded' : 'Not Seeded' }}
              </span>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <button
                type="button"
                @click="showSeedConfirm = true"
                :disabled="dummyStatus.seeded || isSeeding || dummyLoading"
                class="btn-primary flex items-center gap-2"
                :title="dummyStatus.seeded ? 'Clear existing dummy data before seeding again' : 'Seed dummy test data'"
              >
                <Database class="w-4 h-4" />
                {{ isSeeding ? 'Seeding...' : 'Seed Dummy Data' }}
              </button>
              <button
                type="button"
                @click="clearConfirmText = ''; showClearConfirm = true"
                :disabled="!dummyStatus.seeded || isClearing || dummyLoading"
                class="btn-danger flex items-center gap-2"
              >
                <Trash2 class="w-4 h-4" />
                {{ isClearing ? 'Clearing...' : 'Clear Dummy Data' }}
              </button>
            </div>
          </div>

          <p v-if="dummyStatus.seeded" class="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            Dummy data is currently present. Clear existing dummy data first before seeding again.
          </p>

          <div class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 pt-2">
            <div class="p-3 bg-gray-50 rounded-lg text-center">
              <p class="text-xs text-text-secondary">Organizations</p>
              <p class="text-xl font-bold text-text-primary mt-0.5">{{ dummyStatus.counts.organizations }}</p>
            </div>
            <div class="p-3 bg-gray-50 rounded-lg text-center">
              <p class="text-xs text-text-secondary">Declarants</p>
              <p class="text-xl font-bold text-text-primary mt-0.5">{{ dummyStatus.counts.declarants }}</p>
            </div>
            <div class="p-3 bg-gray-50 rounded-lg text-center">
              <p class="text-xs text-text-secondary">Declarations</p>
              <p class="text-xl font-bold text-text-primary mt-0.5">{{ dummyStatus.counts.declarations }}</p>
            </div>
            <div class="p-3 bg-gray-50 rounded-lg text-center">
              <p class="text-xs text-text-secondary">Verifications</p>
              <p class="text-xl font-bold text-text-primary mt-0.5">{{ dummyStatus.counts.verifications }}</p>
            </div>
            <div class="p-3 bg-gray-50 rounded-lg text-center">
              <p class="text-xs text-text-secondary">Visits</p>
              <p class="text-xl font-bold text-text-primary mt-0.5">{{ dummyStatus.counts.visits }}</p>
            </div>
            <div class="p-3 bg-gray-50 rounded-lg text-center">
              <p class="text-xs text-text-secondary">Activities</p>
              <p class="text-xl font-bold text-text-primary mt-0.5">{{ dummyStatus.counts.activities }}</p>
            </div>
            <div class="p-3 bg-gray-50 rounded-lg text-center">
              <p class="text-xs text-text-secondary">Test Users</p>
              <p class="text-xl font-bold text-text-primary mt-0.5">{{ dummyStatus.counts.users }}</p>
            </div>
          </div>
        </div>

        <!-- Test User Credentials Reference (when seeded) -->
        <div v-if="dummyStatus.seeded" class="card p-5 space-y-3">
          <h3 class="font-semibold text-text-primary text-sm">Seeded Test User Accounts (Password: <code class="bg-gray-100 px-1.5 py-0.5 rounded">Test1234</code>)</h3>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 text-xs">
            <div class="p-2.5 bg-gray-50 rounded border border-border">
              <p class="font-mono font-semibold text-primary">director.test</p>
              <p class="text-text-secondary">Role: Director</p>
            </div>
            <div class="p-2.5 bg-gray-50 rounded border border-border">
              <p class="font-mono font-semibold text-primary">admin.test</p>
              <p class="text-text-secondary">Role: Admin</p>
            </div>
            <div class="p-2.5 bg-gray-50 rounded border border-border">
              <p class="font-mono font-semibold text-primary">registry.test</p>
              <p class="text-text-secondary">Role: Registry</p>
            </div>
            <div class="p-2.5 bg-gray-50 rounded border border-border">
              <p class="font-mono font-semibold text-primary">verification.test</p>
              <p class="text-text-secondary">Role: Verification</p>
            </div>
            <div class="p-2.5 bg-gray-50 rounded border border-border">
              <p class="font-mono font-semibold text-primary">viewer.test</p>
              <p class="text-text-secondary">Role: Viewer</p>
            </div>
          </div>
        </div>

        <!-- Seed Confirm Modal -->
        <Modal v-model="showSeedConfirm" title="Seed Dummy Test Data" size="md">
          <div class="space-y-3 text-sm text-text-secondary">
            <p>This will atomically insert flagged test data (<code>is_dummy = 1</code>):</p>
            <ul class="list-disc list-inside space-y-1 text-text-primary">
              <li>18 Organizations (6 FPO, 6 SPO, 6 LGPO)</li>
              <li>120 Declarants across all organizations</li>
              <li>90 Declarations with valid reference numbers</li>
              <li>25 Verification records (15 due/overdue + 10 recent)</li>
              <li>12 Visits &amp; 15 Activities</li>
              <li>5 Test Users (one per role, password <code>Test1234</code>)</li>
            </ul>
            <p class="text-xs">Real records, office settings, license, and the default admin user are never modified.</p>
          </div>
          <template #footer>
            <button type="button" @click="showSeedConfirm = false" :disabled="isSeeding" class="btn-secondary">Cancel</button>
            <button type="button" @click="executeSeedDummy" :disabled="isSeeding" class="btn-primary">
              {{ isSeeding ? 'Seeding...' : 'Confirm Seed' }}
            </button>
          </template>
        </Modal>

        <!-- Seed Success Modal (shows credentials) -->
        <Modal v-model="showSeedSuccessModal" title="Dummy Data Seeded Successfully" size="md">
          <div v-if="lastSeedResult" class="space-y-4 text-sm">
            <p class="text-green-800 font-medium">
              Test data seeded using state code <code class="bg-green-50 px-1.5 py-0.5 rounded">{{ lastSeedResult.state_code_used }}</code>.
            </p>
            <div class="overflow-x-auto border border-border rounded-lg">
              <table class="table text-xs">
                <thead>
                  <tr>
                    <th>Username</th>
                    <th>Role</th>
                    <th>Password</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="u in lastSeedResult.test_users" :key="u.username">
                    <td class="font-mono font-semibold text-primary">{{ u.username }}</td>
                    <td class="capitalize">{{ u.role }}</td>
                    <td class="font-mono">{{ u.password }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
          <template #footer>
            <button type="button" @click="showSeedSuccessModal = false" class="btn-primary">Done</button>
          </template>
        </Modal>

        <!-- Clear Confirm Modal (requires typing CLEAR) -->
        <Modal v-model="showClearConfirm" title="Clear Dummy Test Data" size="md">
          <div class="space-y-3 text-sm text-text-secondary">
            <p>
              This will permanently delete all <code>is_dummy = 1</code> rows in FK-safe order and reset dummy reference sequences.
              Real records, settings, license, and the default <code>admin</code> account will not be touched.
            </p>
            <div>
              <label class="label-field">Type <strong>CLEAR</strong> to confirm *</label>
              <input
                v-model="clearConfirmText"
                type="text"
                class="input-field font-mono"
                placeholder="Type CLEAR"
                autocomplete="off"
              />
            </div>
          </div>
          <template #footer>
            <button type="button" @click="showClearConfirm = false; clearConfirmText = ''" :disabled="isClearing" class="btn-secondary">Cancel</button>
            <button
              type="button"
              @click="executeClearDummy"
              :disabled="isClearing || clearConfirmText.trim() !== 'CLEAR'"
              class="btn-danger"
            >
              {{ isClearing ? 'Clearing...' : 'Clear Dummy Data' }}
            </button>
          </template>
        </Modal>
      </div>

      <!-- About Tab -->
      <div v-if="activeTab === 'about'" class="p-6 space-y-6">
        <div class="card p-6 max-w-md">
          <div class="text-center mb-6">
            <div class="w-20 h-20 rounded-xl bg-primary flex items-center justify-center mx-auto mb-4">
              <Shield class="w-10 h-10 text-white" />
            </div>
            <h2 class="text-xl font-bold text-text-primary">CCB Asset Declaration</h2>
            <p class="text-text-secondary mt-1">State Office Management System · Version 1.0.0</p>
          </div>

          <div class="space-y-4 text-sm">
            <div class="flex justify-between py-2 border-b border-border">
              <span class="text-text-secondary">Application</span>
              <span class="font-medium">CCB Asset Declaration</span>
            </div>
            <div class="flex justify-between py-2 border-b border-border">
              <span class="text-text-secondary">Version</span>
              <span class="font-medium">1.0.0</span>
            </div>
            <div class="flex justify-between py-2 border-b border-border">
              <span class="text-text-secondary">License</span>
              <span class="font-medium text-primary">{{ licenseStore.state?.label || 'Trial' }}</span>
            </div>
            <div class="flex justify-between py-2 border-b border-border">
              <span class="text-text-secondary">Framework</span>
              <span class="font-medium">Tauri 2 + Vue 3</span>
            </div>
            <div class="flex justify-between py-2 border-b border-border">
              <span class="text-text-secondary">Database</span>
              <span class="font-medium">SQLite (Offline Local)</span>
            </div>
            <div v-if="dbInfo?.db_path" class="flex justify-between gap-4 py-2 border-b border-border">
              <span class="text-text-secondary shrink-0">Database Location</span>
              <span class="font-mono text-xs text-right break-all text-text-primary">{{ dbInfo.db_path }}</span>
            </div>
            <div class="flex justify-between py-2">
              <span class="text-text-secondary">Build Date</span>
              <span class="font-medium">{{ new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) }}</span>
            </div>
          </div>

          <!-- Developer Information -->
          <div class="mt-6 pt-6 border-t border-border space-y-4">
            <div>
              <h3 class="text-base font-semibold text-text-primary">Developer / Vendor Information</h3>
              <p class="text-xs text-text-secondary mt-0.5">
                Contact your software developer/vendor for license activation, annual renewal, permanent license reissue, or PC replacement.
              </p>
            </div>

            <form v-if="authStore.isDirector" @submit.prevent="saveDeveloperInfo" class="space-y-3 max-w-xl">
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label class="label-field">Developer Name</label>
                  <input v-model="devInfo.dev_name" type="text" class="input-field" placeholder="e.g. Software Vendor Name" />
                </div>
                <div>
                  <label class="label-field">Company / Brand</label>
                  <input v-model="devInfo.dev_company" type="text" class="input-field" placeholder="e.g. Vendor Tech Ltd" />
                </div>
                <div>
                  <label class="label-field">Phone / WhatsApp</label>
                  <input v-model="devInfo.dev_phone" type="text" class="input-field" placeholder="e.g. +234 800 000 0000" />
                </div>
                <div>
                  <label class="label-field">Email</label>
                  <input v-model="devInfo.dev_email" type="email" class="input-field" placeholder="e.g. support@vendor.example" />
                </div>
                <div class="sm:col-span-2">
                  <label class="label-field">Website</label>
                  <input v-model="devInfo.dev_website" type="text" class="input-field" placeholder="e.g. https://vendor.example" />
                </div>
              </div>
              <div class="flex justify-end">
                <button type="submit" :disabled="isSavingDevInfo" class="btn-primary text-sm flex items-center gap-2">
                  <Save class="w-4 h-4" />
                  {{ isSavingDevInfo ? 'Saving...' : 'Save Developer Info' }}
                </button>
              </div>
            </form>

            <div v-else class="p-4 bg-gray-50 rounded-lg text-sm space-y-1.5">
              <div v-if="devInfo.dev_name || devInfo.dev_company || devInfo.dev_phone || devInfo.dev_email || devInfo.dev_website">
                <p v-if="devInfo.dev_company" class="font-semibold text-text-primary">{{ devInfo.dev_company }}</p>
                <p v-if="devInfo.dev_name" class="text-text-secondary">Developer: {{ devInfo.dev_name }}</p>
                <p v-if="devInfo.dev_phone" class="text-text-secondary">Phone / WhatsApp: {{ devInfo.dev_phone }}</p>
                <p v-if="devInfo.dev_email" class="text-text-secondary">Email: {{ devInfo.dev_email }}</p>
                <p v-if="devInfo.dev_website" class="text-text-secondary">Website: {{ devInfo.dev_website }}</p>
              </div>
              <p v-else class="text-text-secondary text-xs">
                Vendor contact details have not been configured yet. Director can add them here.
              </p>
            </div>
          </div>

          <div class="mt-6 p-4 bg-gray-50 rounded-lg text-xs text-text-secondary">
            <p class="font-medium mb-2">Included Modules:</p>
            <ul class="space-y-1 list-disc list-inside">
              <li>Organization (MDA) & Declarant Management with Excel Import/Export</li>
              <li>Declaration Receiving & Official FORM CCB 1 Acknowledgement Slips</li>
              <li>Defaulters Tracking, 4-Year Verification & Organization Visits</li>
              <li>Activities Log, Audit Trail & Compliance Reports</li>
              <li>Ed25519 Yearly Licensing & Offline Database Backup/Restore</li>
              <li>Role-Based Access Control</li>
            </ul>
          </div>
        </div>
      </div>
    </div>

    <!-- Confirm State Code Change Modal (Director only when active license exists) -->
    <Modal :show="showStateChangeConfirm" title="Confirm State Code Change" @close="showStateChangeConfirm = false">
      <div class="space-y-4">
        <div class="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm flex items-start gap-2">
          <AlertTriangle class="w-5 h-5 flex-shrink-0 mt-0.5 text-red-600" />
          <div>
            <p class="font-semibold">Warning: Active License Will Become Invalid</p>
            <p class="mt-1">
              Changing State Code from <strong>{{ originalStateCode }}</strong> to
              <strong>{{ officeSettings.state_code }}</strong> will immediately invalidate your active license and place the app in Read-Only mode until a valid license for
              <strong>{{ officeSettings.state_code }}</strong> is activated.
            </p>
          </div>
        </div>

        <div>
          <label class="label-field">
            Type <strong>{{ officeSettings.state_code }}</strong> to confirm this change:
          </label>
          <input
            v-model="stateChangeConfirmText"
            type="text"
            class="input-field uppercase font-mono"
            :placeholder="officeSettings.state_code"
          />
        </div>

        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="btn-secondary" @click="showStateChangeConfirm = false">Cancel</button>
          <button
            type="button"
            class="btn-primary bg-red-700 hover:bg-red-800"
            :disabled="stateChangeConfirmText.trim().toUpperCase() !== String(officeSettings.state_code || '').trim().toUpperCase()"
            @click="confirmStateCodeChange"
          >
            Confirm &amp; Change State Code
          </button>
        </div>
      </div>
    </Modal>
  </div>
</template>