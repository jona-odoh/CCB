/**
 * License service - handles trial, activation, renewal, and read-only mode
 * Uses WebCrypto API (SubtleCrypto) for Ed25519 signature verification
 * Works fully offline in Tauri WebView2 (Edge/Chromium)
 */

import { db } from './db';
import { useSettingsStore } from '@/stores/settings';

// Ed25519 public key embedded in the app (raw 32 bytes, base64)
// Generated via: node tools/keygen/keygen.js generate-keypair --out-dir C:\dev\ccb-keys
// Vendor keeps private.pem strictly offline outside the repository.
export const EMBEDDED_PUBLIC_KEY_B64 = 'CU5HjWPCwzcqOxuQLPZu+XQF88buHrnY0a71nYs6An4=';

const TRIAL_DAYS = 30;
const GRACE_DAYS = 14;

/**
 * Get the stored license from database
 */
export async function getStoredLicense() {
  try {
    const row = await db.selectOne(
      `SELECT payload, signature, public_key, created_at, updated_at FROM license WHERE id = 'single'`
    );
    return row;
  } catch (error) {
    console.error('Failed to get stored license:', error);
    return null;
  }
}

/**
 * Get machine ID - generate stable fingerprint if not exists
 */
export async function getMachineId() {
  const settingsStore = useSettingsStore();
  let machineId = settingsStore.settings.machine_id;

  if (!machineId) {
    // Generate stable machine fingerprint
    machineId = generateMachineId();
    await settingsStore.updateSetting('machine_id', machineId);
  }

  return machineId;
}

/**
 * Generate a stable machine fingerprint
 * Generated once, then persisted in settings so it stays stable
 */
function generateMachineId() {
  const components = [
    navigator.userAgent || 'unknown',
    (screen.width || 0) + 'x' + (screen.height || 0),
    navigator.hardwareConcurrency || 'unknown',
    Intl.DateTimeFormat().resolvedOptions().timeZone || 'unknown',
    navigator.language || 'unknown',
  ];

  // FNV-1a style hash
  let hash = 0x811c9dc5;
  const str = components.join('|');
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = (hash * 0x01000193) >>> 0;
  }

  const fingerprint = hash.toString(16).padStart(8, '0').toUpperCase();
  const randomPart = globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  return `CCB-${fingerprint}-${randomPart}`;
}

/**
 * Set a setting value directly in the settings table (upsert).
 * Settings rows are seeded by migrations; this also inserts if missing.
 */
async function setSetting(key, value) {
  await db.execute(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, value]
  );
  const settingsStore = useSettingsStore();
  settingsStore.settings[key] = value;
}

/**
 * Get trial status from settings. Seeds trial_started_at on first run.
 */
export async function getTrialStatus() {
  const settingsStore = useSettingsStore();
  if (!settingsStore.settings || Object.keys(settingsStore.settings).length === 0) {
    await settingsStore.loadSettings();
  }
  const trialStartedAt = settingsStore.settings.trial_started_at;
  const licenseStatus = settingsStore.settings.license_status || 'trial';

  if (!trialStartedAt) {
    const now = db.nowISO();
    await setSetting('trial_started_at', now);
    return { status: 'trial', daysRemaining: TRIAL_DAYS, trialStartedAt: now };
  }

  // Trial started date is stored as 'YYYY-MM-DD HH:MM:SS'
  const trialStart = new Date(String(trialStartedAt).replace(' ', 'T'));
  const now = new Date();
  const daysElapsed = Math.floor((now - trialStart) / 86400000);
  const daysRemaining = Math.max(0, TRIAL_DAYS - daysElapsed);

  if (licenseStatus === 'licensed') {
    return { status: 'trial', daysRemaining, trialStartedAt, licenseActive: true };
  }

  return { status: 'trial', daysRemaining, trialStartedAt };
}

/**
 * Get full license status (for licensed installations)
 */
export async function getLicenseStatus() {
  const license = await getStoredLicense();
  if (!license) {
    return { status: 'none', daysRemaining: 0, isValid: false };
  }

  try {
    const payload = JSON.parse(license.payload);
    const isPermanent = payload.permanent === true && (payload.expiry === null || payload.expiry === undefined || payload.expiry === '');

    // Always verify against the embedded public key (never trust DB public_key column)
    const isValid = await verifyLicenseSignature(
      license.payload,
      license.signature,
      EMBEDDED_PUBLIC_KEY_B64
    );

    // Check machine ID binding (required for permanent, optional for annual)
    const currentMachineId = await getMachineId();
    let machineMatch = true;
    let machineMismatchMessage = null;
    if (isPermanent && !payload.machine_id) {
      machineMatch = false;
      machineMismatchMessage = 'Permanent license must be bound to a Machine ID.';
    } else if (payload.machine_id) {
      machineMatch = payload.machine_id === currentMachineId;
      if (!machineMatch) {
        machineMismatchMessage = `License is bound to a different machine (expected: ${payload.machine_id}, current: ${currentMachineId}).`;
      }
    }

    if (!isValid || !machineMatch) {
      return {
        status: 'invalid',
        daysRemaining: isPermanent ? null : 0,
        permanent: isPermanent,
        version: payload.version || '1.x',
        issued: payload.issued,
        expiry: isPermanent ? null : payload.expiry,
        state: payload.state,
        office: payload.office,
        plan: payload.plan,
        machineId: payload.machine_id,
        errorMessage: !isValid ? 'Invalid license signature.' : machineMismatchMessage,
        isValid: false,
      };
    }

    if (isPermanent) {
      return {
        status: 'licensed',
        permanent: true,
        version: payload.version || '1.x',
        daysRemaining: null,
        graceDaysRemaining: 0,
        issued: payload.issued,
        expiry: null,
        state: payload.state,
        office: payload.office,
        plan: payload.plan || 'permanent',
        machineId: payload.machine_id,
        isValid: true,
      };
    }

    const expiryDate = new Date(payload.expiry + 'T23:59:59');
    const now = new Date();
    const daysRemaining = Math.ceil((expiryDate - now) / 86400000);

    let status = 'licensed';
    if (daysRemaining <= 0) {
      status = 'expired';
    } else if (daysRemaining <= GRACE_DAYS) {
      status = 'grace';
    }

    return {
      status,
      permanent: false,
      version: payload.version || '1.x',
      daysRemaining: Math.max(0, daysRemaining),
      graceDaysRemaining: status === 'expired' ? Math.max(0, GRACE_DAYS + daysRemaining) : 0,
      issued: payload.issued,
      expiry: payload.expiry,
      state: payload.state,
      office: payload.office,
      plan: payload.plan,
      machineId: payload.machine_id,
      isValid: true,
    };
  } catch (error) {
    console.error('Failed to parse license:', error);
    return { status: 'invalid', daysRemaining: 0, isValid: false };
  }
}

/**
 * Verify Ed25519 signature using WebCrypto API
 * @param {string} payload - JSON string of license payload
 * @param {string} signatureB64 - base64 signature
 * @param {string} publicKeyB64 - base64 raw public key (32 bytes)
 */
export async function verifyLicenseSignature(payload, signatureB64, publicKeyB64) {
  try {
    // Decode base64
    const signature = base64ToUint8Array(signatureB64);
    const publicKeyRaw = base64ToUint8Array(publicKeyB64);

    if (publicKeyRaw.length !== 32) {
      console.error('Invalid public key length:', publicKeyRaw.length);
      return false;
    }

    // Import public key
    const cryptoKey = await crypto.subtle.importKey(
      'raw',
      publicKeyRaw,
      { name: 'Ed25519' },
      false,
      ['verify']
    );

    // Verify
    const encoder = new TextEncoder();
    const data = encoder.encode(payload);
    return await crypto.subtle.verify(
      { name: 'Ed25519' },
      cryptoKey,
      signature,
      data
    );
  } catch (error) {
    console.error('Signature verification failed:', error);
    return false;
  }
}

/**
 * Decode a license key of the form base64url(payload).base64url(signature)
 * Returns { payload, payloadJson, signatureB64 } or throws Error with message.
 */
export function decodeLicenseKey(licenseKey) {
  const parts = String(licenseKey || '').trim().split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error('Invalid license key format (expected payload.signature)');
  }

  const payloadJson = base64UrlDecodeToUtf8(parts[0]);
  let payload;
  try {
    payload = JSON.parse(payloadJson);
  } catch {
    throw new Error('License payload is not valid JSON');
  }

  return { payload, payloadJson, signatureB64: base64UrlToBase64(parts[1]) };
}

/**
 * Activate license with a signed license key
 * @param {string} licenseKey - base64url(payload).base64url(signature)
 */
export async function activateLicense(licenseKey) {
  try {
    const { payload, payloadJson, signatureB64 } = decodeLicenseKey(licenseKey);
    const isPermanent = payload.permanent === true && (payload.expiry === null || payload.expiry === undefined || payload.expiry === '');

    // Verify required fields
    if (!payload.state || !payload.office || !payload.issued || !payload.plan) {
      return { success: false, error: 'License payload missing required fields (state, office, issued, plan)' };
    }
    if (!isPermanent && !payload.expiry) {
      return { success: false, error: 'Annual license payload missing expiry date' };
    }
    if (isPermanent && !payload.machine_id) {
      return { success: false, error: 'Permanent license must be bound to a Machine ID' };
    }

    // Verify signature
    const isValid = await verifyLicenseSignature(payloadJson, signatureB64, EMBEDDED_PUBLIC_KEY_B64);
    if (!isValid) {
      return { success: false, error: 'Invalid license signature' };
    }

    // Check machine ID binding (required for permanent, optional for annual)
    if (payload.machine_id) {
      const currentMachineId = await getMachineId();
      if (payload.machine_id !== currentMachineId) {
        return {
          success: false,
          error: `License is bound to a different machine (expected: ${payload.machine_id}, current: ${currentMachineId}).`,
        };
      }
    }

    // Check expiry for non-permanent licenses
    if (!isPermanent) {
      const expiryDate = new Date(payload.expiry + 'T23:59:59');
      if (expiryDate < new Date()) {
        return { success: false, error: 'License has already expired' };
      }
    }

    // Store license + update status
    const nowISO = db.nowISO();
    await db.transaction([
      {
        sql: `INSERT OR REPLACE INTO license (id, payload, signature, public_key, created_at, updated_at)
              VALUES ('single', ?, ?, ?, ?, ?)`,
        params: [payloadJson, signatureB64, EMBEDDED_PUBLIC_KEY_B64, nowISO, nowISO],
      },
      {
        sql: `INSERT INTO settings (key, value) VALUES ('license_status', 'licensed')
              ON CONFLICT(key) DO UPDATE SET value = 'licensed'`,
        params: [],
      },
    ]);

    const settingsStore = useSettingsStore();
    settingsStore.settings.license_status = 'licensed';

    return { success: true, payload };
  } catch (error) {
    console.error('License activation failed:', error);
    return { success: false, error: String(error?.message || error) };
  }
}

/**
 * Renew license (same as activate; keygen extends from current expiry)
 */
export async function renewLicense(licenseKey) {
  return await activateLicense(licenseKey);
}

/**
 * Get current license state for UI (badge, banner, read-only, etc.)
 * Precedence: stored license > trial > grace > expired/invalid (read-only)
 */
export async function getLicenseState() {
  const trialStatus = await getTrialStatus();
  const licenseStatus = await getLicenseStatus();

  // A stored license exists - it drives the state
  if (licenseStatus.status !== 'none') {
    if (licenseStatus.status === 'licensed') {
      if (licenseStatus.permanent) {
        return {
          type: 'licensed',
          permanent: true,
          version: licenseStatus.version || '1.x',
          label: 'Licensed · Permanent',
          daysRemaining: null,
          expiry: null,
          issued: licenseStatus.issued,
          state: licenseStatus.state,
          office: licenseStatus.office,
          plan: 'permanent',
          machineId: licenseStatus.machineId,
          showBanner: false,
          bannerMessage: null,
          readOnly: false,
        };
      }
      return {
        type: 'licensed',
        permanent: false,
        version: licenseStatus.version || '1.x',
        label: `Licensed (${licenseStatus.daysRemaining} days)`,
        daysRemaining: licenseStatus.daysRemaining,
        expiry: licenseStatus.expiry,
        issued: licenseStatus.issued,
        state: licenseStatus.state,
        office: licenseStatus.office,
        plan: licenseStatus.plan,
        machineId: licenseStatus.machineId,
        showBanner: licenseStatus.daysRemaining <= 30,
        bannerMessage: licenseStatus.daysRemaining <= 14
          ? `License expires in ${licenseStatus.daysRemaining} day(s). Renew to continue.`
          : null,
        readOnly: false,
      };
    }
    if (licenseStatus.status === 'grace') {
      return {
        type: 'grace',
        label: `Renewal due: ${licenseStatus.daysRemaining} days left`,
        daysRemaining: licenseStatus.daysRemaining,
        expiry: licenseStatus.expiry,
        issued: licenseStatus.issued,
        state: licenseStatus.state,
        office: licenseStatus.office,
        plan: licenseStatus.plan,
        showBanner: true,
        bannerMessage: `License expires in ${licenseStatus.daysRemaining} day(s). Renew to continue full access.`,
        readOnly: false,
      };
    }
    if (licenseStatus.status === 'expired') {
      const graceLeft = licenseStatus.graceDaysRemaining;
      if (graceLeft > 0) {
        return {
          type: 'grace',
          label: `Grace period: ${graceLeft} days left`,
          daysRemaining: graceLeft,
          expiry: licenseStatus.expiry,
          state: licenseStatus.state,
          office: licenseStatus.office,
          plan: licenseStatus.plan,
          showBanner: true,
          bannerMessage: `License expired. You have ${graceLeft} day(s) to renew before read-only mode.`,
          readOnly: false,
        };
      }
      return {
        type: 'expired',
        label: 'License Expired',
        daysRemaining: 0,
        expiry: licenseStatus.expiry,
        state: licenseStatus.state,
        office: licenseStatus.office,
        plan: licenseStatus.plan,
        showBanner: true,
        bannerMessage: 'License has expired. Please renew to regain full functionality.',
        readOnly: true,
      };
    }
    // invalid
    return {
      type: 'invalid',
      label: 'License Invalid',
      daysRemaining: 0,
      showBanner: true,
      bannerMessage: licenseStatus.errorMessage || 'The stored license is invalid or bound to another machine. Please re-activate.',
      readOnly: true,
    };
  }

  // No license stored - trial drives the state
  if (trialStatus.daysRemaining > 0) {
    return {
      type: 'trial',
      label: `Trial: ${trialStatus.daysRemaining} days left`,
      daysRemaining: trialStatus.daysRemaining,
      showBanner: true,
      bannerMessage: trialStatus.daysRemaining <= 7
        ? `Trial expires in ${trialStatus.daysRemaining} day(s). Please activate your license.`
        : `Trial period: ${trialStatus.daysRemaining} days remaining.`,
      readOnly: false,
    };
  }

  // Trial expired - grace period of 14 days from expiry
  const trialExpiredAt = new Date(String(trialStatus.trialStartedAt).replace(' ', 'T'));
  trialExpiredAt.setDate(trialExpiredAt.getDate() + TRIAL_DAYS);
  const graceEnd = new Date(trialExpiredAt);
  graceEnd.setDate(graceEnd.getDate() + GRACE_DAYS);
  const graceLeft = Math.max(0, Math.ceil((graceEnd - new Date()) / 86400000));

  if (graceLeft > 0) {
    return {
      type: 'grace',
      label: `Grace period: ${graceLeft} days left`,
      daysRemaining: graceLeft,
      showBanner: true,
      bannerMessage: `Trial expired. You have ${graceLeft} day(s) to activate before read-only mode.`,
      readOnly: false,
    };
  }

  return {
    type: 'expired',
    label: 'License Required',
    daysRemaining: 0,
    showBanner: true,
    bannerMessage: 'Trial and grace period have ended. Activate a license to regain full functionality.',
    readOnly: true,
  };
}

/**
 * Check if app is in read-only mode (blocks create/edit/receive/import)
 */
export async function isReadOnlyMode() {
  const state = await getLicenseState();
  return !!state.readOnly;
}

/**
 * Base64 / base64url utilities
 */
function base64ToUint8Array(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function base64UrlToBase64(str) {
  let s = str.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return s;
}

function base64UrlDecodeToUtf8(str) {
  const bytes = base64ToUint8Array(base64UrlToBase64(str));
  return new TextDecoder().decode(bytes);
}

/**
 * Import license from file (File object)
 */
export async function importLicenseFromFile(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const content = e.target.result;
        const result = await activateLicense(content.trim());
        resolve(result);
      } catch (error) {
        resolve({ success: false, error: String(error?.message || error) });
      }
    };
    reader.onerror = () => resolve({ success: false, error: 'Failed to read license file' });
    reader.readAsText(file);
  });
}

/**
 * Format days remaining for display
 */
export function formatDaysRemaining(days) {
  if (days <= 0) return 'Expired';
  if (days === 1) return '1 day';
  return `${days} days`;
}