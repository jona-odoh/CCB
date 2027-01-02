// Slip generation service - Exact FORM CCB 1 format
// Reference: FPO/NAS/NYSC/26/000039 = CATEGORY/STATE_CODE(3)/MDA_OR_LGA_CODE/YEAR2/6-digit
import { db } from './db';

const CATEGORIES = ['LGPO', 'SPO', 'FPO'];

// State code map - 36 states + FCT
export const STATE_CODE_MAP = {
  'Abia': 'ABI', 'Adamawa': 'ADA', 'Akwa Ibom': 'AKW', 'Anambra': 'ANA',
  'Bauchi': 'BAU', 'Bayelsa': 'BAY', 'Benue': 'BEN', 'Borno': 'BOR',
  'Cross River': 'CRS', 'Delta': 'DEL', 'Ebonyi': 'EBO', 'Edo': 'EDO',
  'Ekiti': 'EKI', 'Enugu': 'ENU', 'FCT': 'FCT', 'FCT Abuja': 'FCT',
  'Gombe': 'GOM', 'Imo': 'IMO', 'Jigawa': 'JIG', 'Kaduna': 'KAD',
  'Kano': 'KAN', 'Katsina': 'KAT', 'Kebbi': 'KEB', 'Kogi': 'KOG',
  'Kwara': 'KWA', 'Lagos': 'LAG', 'Nasarawa': 'NAS', 'Niger': 'NIG',
  'Ogun': 'OGU', 'Ondo': 'OND', 'Osun': 'OSU', 'Oyo': 'OYO',
  'Plateau': 'PLA', 'Rivers': 'RIV', 'Sokoto': 'SOK', 'Taraba': 'TAR',
  'Yobe': 'YOB', 'Zamfara': 'ZAM'
};

const CODE_TO_STATE_NAME = {};
for (const [name, code] of Object.entries(STATE_CODE_MAP)) {
  if (!CODE_TO_STATE_NAME[code] || name === 'FCT Abuja') {
    CODE_TO_STATE_NAME[code] = name;
  }
}

export function getStateNameByCode(code) {
  if (!code) return '';
  return CODE_TO_STATE_NAME[String(code).trim().toUpperCase()] || '';
}

export function getStateCode(stateName) {
  if (!stateName) return '';
  // Try exact match first
  if (STATE_CODE_MAP[stateName]) return STATE_CODE_MAP[stateName];
  // Try case-insensitive match
  const normalized = stateName.trim();
  for (const [name, code] of Object.entries(STATE_CODE_MAP)) {
    if (name.toLowerCase() === normalized.toLowerCase()) return code;
  }
  // Fallback: first 3 letters uppercase
  return normalized.slice(0, 3).toUpperCase();
}

/**
 * Generate acknowledgement reference number for a declaration
 * Format: CATEGORY/STATE_CODE/ORG_CODE/YEAR2/6-digit
 * Examples:
 *   FPO/NAS/NYSC/26/000039
 *   SPO/NAS/MOH/26/000001
 *   LGPO/NAS/LAFIA/26/000001
 * 
 * Uses atomic increment on reference_sequences table.
 * If declaration already has reference_no, return existing (never regenerate).
 */
export async function generateReference(declaration, declarant, org) {
  // If declaration already has a reference_no, return it
  if (declaration?.reference_no) {
    return declaration.reference_no;
  }

  const category = org?.category || declarant?.category;
  if (!category || !CATEGORIES.includes(category)) {
    throw new Error('Invalid or missing category for reference generation');
  }

  // Get state name and code from settings
  const [stateSetting, stateCodeSetting] = await Promise.all([
    db.selectOne(`SELECT value FROM settings WHERE key = 'state_name'`),
    db.selectOne(`SELECT value FROM settings WHERE key = 'state_code'`)
  ]);
  
  let stateName = stateSetting?.value || '';
  let stateCode = stateCodeSetting?.value || '';
  
  // Derive state_code from state_name if not set
  if (!stateCode && stateName) {
    stateCode = getStateCode(stateName);
    // Save derived code
    await db.execute(
      `UPDATE settings SET value = ? WHERE key = 'state_code'`,
      [stateCode]
    );
  }
  
  if (!stateCode) {
    throw new Error('State code not configured in settings');
  }

  // Determine org_code: for LGPO use LGA, for SPO/FPO use org.code
  let orgCode;
  if (category === 'LGPO') {
    orgCode = (declarant?.lga || org?.lga || '').toUpperCase().replace(/\s+/g, '').replace(/\//g, '');
    if (!orgCode) {
      throw new Error('LGA is required for LGPO category');
    }
  } else {
    orgCode = (org?.code || '').toUpperCase().replace(/\s+/g, '').replace(/\//g, '');
    if (!orgCode) {
      throw new Error('Organization code is required for SPO/FPO category');
    }
  }

  const year = new Date().getFullYear();
  const year2 = year.toString().slice(2); // Last 2 digits

  // Atomically increment sequence for this category/state_code/org_code/year2
  await db.execute(
    `INSERT INTO reference_sequences (category, state_code, org_code, year2, last_number)
     VALUES (?, ?, ?, ?, 1)
     ON CONFLICT(category, state_code, org_code, year2)
     DO UPDATE SET last_number = last_number + 1`,
    [category, stateCode, orgCode, parseInt(year2, 10)]
  );

  // Get the incremented number
  const seq = await db.selectOne(
    `SELECT last_number FROM reference_sequences WHERE category = ? AND state_code = ? AND org_code = ? AND year2 = ?`,
    [category, stateCode, orgCode, parseInt(year2, 10)]
  );

  if (!seq) {
    throw new Error('Failed to retrieve sequence number');
  }

  const paddedNumber = seq.last_number.toString().padStart(6, '0');
  const referenceNo = `${category}/${stateCode}/${orgCode}/${year2}/${paddedNumber}`;

  // Save to declaration
  await db.execute(
    `UPDATE declarations SET reference_no = ?, slip_number = ?, updated_at = ? WHERE id = ?`,
    [referenceNo, referenceNo, db.nowISO(), declaration.id]
  );

  return referenceNo;
}

/**
 * Get the next sequence number without incrementing (for preview)
 */
export async function previewReference(category, orgCode, lga = null) {
  const [stateSetting, stateCodeSetting] = await Promise.all([
    db.selectOne(`SELECT value FROM settings WHERE key = 'state_name'`),
    db.selectOne(`SELECT value FROM settings WHERE key = 'state_code'`)
  ]);
  
  let stateName = stateSetting?.value || '';
  let stateCode = stateCodeSetting?.value || '';
  
  if (!stateCode && stateName) {
    stateCode = getStateCode(stateName);
  }
  
  if (!stateCode) {
    stateCode = 'STA'; // Fallback for preview
  }

  let effectiveOrgCode = orgCode;
  if (category === 'LGPO' && lga) {
    effectiveOrgCode = lga.toUpperCase().replace(/\s+/g, '').replace(/\//g, '');
  } else if (orgCode) {
    effectiveOrgCode = orgCode.toUpperCase().replace(/\s+/g, '').replace(/\//g, '');
  } else {
    effectiveOrgCode = 'CODE';
  }

  const year = new Date().getFullYear();
  const year2 = year.toString().slice(2);
  
  // Check current sequence
  const seq = await db.selectOne(
    `SELECT last_number FROM reference_sequences WHERE category = ? AND state_code = ? AND org_code = ? AND year2 = ?`,
    [category, stateCode, effectiveOrgCode, parseInt(year2, 10)]
  );

  const nextNum = (seq?.last_number || 0) + 1;
  return `${category}/${stateCode}/${effectiveOrgCode}/${year2}/${nextNum.toString().padStart(6, '0')}`;
}

export const DEFAULT_SLIP_HEADER = {
  office_address_line1: 'FEDERAL SECRETARIAT COMPLEX',
  office_address_line2: 'P.M.B. 155, ABUJA F.C.T.',
  office_phone: '+234 (0) 708 374 2283',
  office_email: 'chairmanccb@ccb.gov.ng',
};

export async function getSlipHeaderSettings() {
  const rows = await db.select(
    `SELECT key, value FROM settings WHERE key IN ('office_address_line1', 'office_address_line2', 'office_phone', 'office_email')`
  );
  const map = {};
  for (const r of rows) map[r.key] = r.value;
  return {
    office_address_line1: map.office_address_line1 || DEFAULT_SLIP_HEADER.office_address_line1,
    office_address_line2: map.office_address_line2 || DEFAULT_SLIP_HEADER.office_address_line2,
    office_phone: map.office_phone || DEFAULT_SLIP_HEADER.office_phone,
    office_email: map.office_email || DEFAULT_SLIP_HEADER.office_email,
  };
}

export async function getOfficeName() {
  const result = await db.selectOne(
    `SELECT value FROM settings WHERE key = 'office_name'`
  );
  return result?.value || 'Code of Conduct Bureau, State Office';
}

export async function getIssuingAuthorityName() {
  const result = await db.selectOne(
    `SELECT value FROM settings WHERE key = 'issuing_authority_name'`
  );
  return result?.value || '';
}

export async function getIssuingAuthorityTitle() {
  const result = await db.selectOne(
    `SELECT value FROM settings WHERE key = 'issuing_authority_title'`
  );
  return result?.value || '';
}

export async function getSignatureImage() {
  const result = await db.selectOne(
    `SELECT value FROM settings WHERE key = 'signature_image'`
  );
  return result?.value || null;
}

export async function getPrintSignatureDefault() {
  const result = await db.selectOne(
    `SELECT value FROM settings WHERE key = 'print_signature_default'`
  );
  return result?.value === '1';
}

export function formatDeclarationType(type) {
  switch (type) {
    case 'entry': return 'Entry (4 Years)';
    case 'periodic': return 'Periodic (4 Years)';
    case 'exit': return 'Exit';
    default: return type;
  }
}

export function formatDateForSlip(dateStr) {
  if (!dateStr) return '';
  const date = new Date(dateStr + 'T00:00:00');
  return date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

export function formatReceivedDate(dateStr) {
  if (!dateStr) return '';
  const date = new Date(dateStr + 'T00:00:00');
  return date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).replace(/\//g, '/');
}

export function numberToWords(n) {
  const words = {
    1: 'One', 2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five',
    6: 'Six', 7: 'Seven', 8: 'Eight', 9: 'Nine', 10: 'Ten'
  };
  return words[n] || n.toString();
}