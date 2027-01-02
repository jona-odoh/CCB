import { invoke } from '@tauri-apps/api/core';
import * as XLSX from 'xlsx';
import { toast } from '@/composables/useToast';

/**
 * Open Windows Explorer highlighting the saved file (or folder).
 */
export async function openSavedFolder(path) {
  try {
    await invoke('open_folder', { path });
  } catch (err) {
    toast.error('Failed to open folder: ' + String(err?.message || err));
  }
}

/**
 * Save raw bytes (Uint8Array or number[]) via Rust save_file to user's Downloads folder.
 * Shows full saved path in toast with an "Open Folder" action button.
 */
export async function saveBytesFile(bytes, filename) {
  try {
    const arr = Array.isArray(bytes) ? bytes : Array.from(new Uint8Array(bytes));
    const res = await invoke('save_file', { filename, bytes: arr });
    toast.success(`Saved to ${res.saved_path}`, {
      duration: 8000,
      actionLabel: 'Open Folder',
      onAction: () => openSavedFolder(res.saved_path),
    });
    return res;
  } catch (err) {
    const msg = String(err?.message || err);
    toast.error(`Failed to save ${filename}: ${msg}`);
    throw err;
  }
}

/**
 * Save a SheetJS workbook (.xlsx) via Rust save_file (never uses blocked blob/a.download).
 */
export async function saveWorkbook(workbook, filename) {
  const safeName = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  const out = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  return await saveBytesFile(new Uint8Array(out), safeName);
}

/**
 * Save UTF-8 text file (.csv, .txt, .lic) via Rust save_file.
 */
export async function saveTextFile(text, filename) {
  const bytes = new TextEncoder().encode(String(text ?? ''));
  return await saveBytesFile(bytes, filename);
}
