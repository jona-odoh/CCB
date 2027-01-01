// Slip generation service
import { db } from './db';
import QRCode from 'qrcode';

const CATEGORIES = ['LGPO', 'SPO', 'FPO'];

/**
 * Generate acknowledgement reference number for a declaration
 * Format: LGPO/[LGA]/[STATE]/[YEAR]/[6-digit]
 *         SPO/[MDA CODE]/[STATE]/[YEAR]/[6-digit]
 *         FPO/[MDA CODE]/[STATE]/[YEAR]/[6-digit]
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

  // Get state name from settings
  const stateSetting = await db.selectOne(
    `SELECT value FROM settings WHERE key = 'state_name'`
  );
  const stateName = (stateSetting?.value || '').toUpperCase().replace(/\s+/g, '');
  if (!stateName) {
    throw new Error('State name not configured in settings');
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

  // Atomically increment sequence for this category/org_code/state/year
  await db.execute(
    `INSERT INTO reference_sequences (category, org_code, state_name, year, last_number)
     VALUES (?, ?, ?, ?, 1)
     ON CONFLICT(category, org_code, state_name, year)
     DO UPDATE SET last_number = last_number + 1`,
    [category, orgCode, stateName, year]
  );

  // Get the incremented number
  const seq = await db.selectOne(
    `SELECT last_number FROM reference_sequences WHERE category = ? AND org_code = ? AND state_name = ? AND year = ?`,
    [category, orgCode, stateName, year]
  );

  if (!seq) {
    throw new Error('Failed to retrieve sequence number');
  }

  const paddedNumber = seq.last_number.toString().padStart(6, '0');
  const referenceNo = `${category}/${orgCode}/${stateName}/${year}/${paddedNumber}`;

  // Save to declaration
  await db.execute(
    `UPDATE declarations SET reference_no = ?, updated_at = ? WHERE id = ?`,
    [referenceNo, db.nowISO(), declaration.id]
  );

  return referenceNo;
}

/**
 * Get the next sequence number without incrementing (for preview)
 */
export async function previewReference(category, orgCode, lga = null) {
  const stateSetting = await db.selectOne(
    `SELECT value FROM settings WHERE key = 'state_name'`
  );
  const stateName = (stateSetting?.value || '').toUpperCase().replace(/\s+/g, '');
  
  if (!stateName) {
    return `${category}/${orgCode || 'CODE'}/${stateName || 'STATE'}/${new Date().getFullYear()}/000001`;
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
  
  // Check current sequence
  const seq = await db.selectOne(
    `SELECT last_number FROM reference_sequences WHERE category = ? AND org_code = ? AND state_name = ? AND year = ?`,
    [category, effectiveOrgCode, stateName, year]
  );

  const nextNum = (seq?.last_number || 0) + 1;
  return `${category}/${effectiveOrgCode}/${stateName}/${year}/${nextNum.toString().padStart(6, '0')}`;
}

// Legacy functions kept for compatibility (not used for new references)
export async function getSlipSettings() {
  const settings = await db.select(
    `SELECT value FROM settings WHERE key IN ('slip_prefix', 'next_slip_number')`
  );

  const prefix = settings.find(s => s.key === 'slip_prefix')?.value || 'CCB';
  const nextNumber = parseInt(settings.find(s => s.key === 'next_slip_number')?.value || '1', 10);

  return { prefix, nextNumber };
}

export async function getOfficeName() {
  const result = await db.selectOne(
    `SELECT value FROM settings WHERE key = 'office_name'`
  );
  return result?.value || 'Code of Conduct Bureau, State Office';
}

export async function generateQRCode(referenceNo, declarantName, dateSubmitted) {
  const qrContent = `CCB|${referenceNo}|${declarantName}|${dateSubmitted}`;
  return QRCode.toDataURL(qrContent, {
    width: 128,
    margin: 1,
    color: {
      dark: '#14532D',
      light: '#FFFFFF',
    },
  });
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