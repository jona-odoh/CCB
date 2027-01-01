// Slip generation service
import { db } from './db';
import QRCode from 'qrcode';

export interface SlipData {
  slipNumber: string;
  dateReceived: string;
  declarantName: string;
  staffId: string;
  rank: string;
  gradeLevel: string;
  organization: string;
  department: string;
  declarationType: string;
  formSerialNumber: string;
  nextDueDate: string | null;
  receivedBy: string;
  officeName: string;
}

export async function generateSlipNumber(): Promise<string> {
  // Get settings in a transaction
  const settings = await db.select(
    `SELECT value FROM settings WHERE key IN ('slip_prefix', 'next_slip_number')`
  );

  const prefixSetting = settings.find(s => s.key === 'slip_prefix');
  const nextNumberSetting = settings.find(s => s.key === 'next_slip_number');

  const prefix = prefixSetting?.value || 'CCB/KOG';
  const nextNumber = parseInt(nextNumberSetting?.value || '1', 10);
  const year = new Date().getFullYear();
  const paddedNumber = nextNumber.toString().padStart(6, '0');

  const slipNumber = `${prefix}/${year}/${paddedNumber}`;

  // Increment next_slip_number
  await db.execute(
    `UPDATE settings SET value = ?, updated_at = ? WHERE key = 'next_slip_number'`,
    [(nextNumber + 1).toString(), db.nowISO()]
  );

  return slipNumber;
}

export async function getSlipSettings(): Promise<{ prefix: string; nextNumber: number }> {
  const settings = await db.select(
    `SELECT value FROM settings WHERE key IN ('slip_prefix', 'next_slip_number')`
  );

  const prefix = settings.find(s => s.key === 'slip_prefix')?.value || 'CCB/KOG';
  const nextNumber = parseInt(settings.find(s => s.key === 'next_slip_number')?.value || '1', 10);

  return { prefix, nextNumber };
}

export async function getOfficeName(): Promise<string> {
  const result = await db.selectOne(
    `SELECT value FROM settings WHERE key = 'office_name'`
  );
  return result?.value || 'Code of Conduct Bureau, State Office';
}

export async function generateQRCode(slipNumber: string, declarantName: string, dateSubmitted: string): Promise<string> {
  const qrContent = `CCB|${slipNumber}|${declarantName}|${dateSubmitted}`;
  return QRCode.toDataURL(qrContent, {
    width: 128,
    margin: 1,
    color: {
      dark: '#14532D',
      light: '#FFFFFF',
    },
  });
}

export function formatDeclarationType(type: string): string {
  switch (type) {
    case 'entry': return 'Entry (4 Years)';
    case 'periodic': return 'Periodic (4 Years)';
    case 'exit': return 'Exit';
    default: return type;
  }
}

export function formatDateForSlip(dateStr: string): string {
  if (!dateStr) return '';
  const date = new Date(dateStr + 'T00:00:00');
  return date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}