<script setup>
import { ref, onMounted, computed, watch } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { useLicenseStore } from '@/stores/license';
import { db } from '@/services/db';
import { audit } from '@/services/audit';
import { toast } from '@/composables/useToast';
import { formatStatusLabel } from '@/utils/labels';
import { printHtml } from '@/services/print';
import { saveWorkbook } from '@/services/files';
import * as XLSX from 'xlsx';
import DataTable from '@/components/DataTable.vue';
import Modal from '@/components/Modal.vue';
import {
  Users,
  Plus,
  Search,
  Filter,
  Download,
  Upload,
  FileSpreadsheet,
  Printer,
  Eye,
  Edit,
  Trash2,
  ChevronDown,
  AlertTriangle,
  Building2,
  MapPin,
  Layers,
} from 'lucide-vue-next';
import { useSettingsStore } from '@/stores/settings';

const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();
const settingsStore = useSettingsStore();
const licenseStore = useLicenseStore();
const canManage = computed(() => (authStore.isAdmin || authStore.isDirector || authStore.isRegistry) && !licenseStore.isReadOnly);

const isLoading = ref(false);
const duplicateWarning = ref('');
const searchQuery = ref('');
const orgFilter = ref('');
const statusFilter = ref('');
const cycleFilter = ref('');
const lgaFilter = ref('');
const categoryFilter = ref('');
const organizations = ref([]);
const declarants = ref([]);
const years = ref([]);
const availableLgas = ref([]);

const showAddModal = ref(false);
const showEditModal = ref(false);
const showImportModal = ref(false);
const editingDeclarant = ref(null);
const showDeleteConfirm = ref(false);
const declarantToDelete = ref(null);

const formData = ref({
  organization_id: '',
  full_name: '',
  staff_id: '',
  rank: '',
  grade_level: '',
  department: '',
  phone: '',
  email: '',
  date_of_assumption: '',
  date_due_for_declaration: '',
  declaration_cycle_year: new Date().getFullYear(),
  remarks: '',
  notes: '',
  category: '',
  lga: '',
});

const importFile = ref(null);
const importPreview = ref([]);
const importTargetOrg = ref('');
const skipDuplicates = ref(true);
const importResults = ref({ success: 0, skipped: 0, errors: [] });
const showImportResults = ref(false);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(val) {
  if (!val) return true;
  if (!ISO_DATE_RE.test(val)) return false;
  const [y, m, d] = val.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

const columns = [
  { key: 'latest_reference_no', label: 'Reference No.', sortable: true },
  { key: 'staff_id', label: 'Staff ID', sortable: true },
  { key: 'full_name', label: 'Name', sortable: true },
  { key: 'rank', label: 'Rank', sortable: true },
  { key: 'organization_name', label: 'Organization', sortable: true },
  { key: 'department', label: 'Department', sortable: true },
  { key: 'organization_category', label: 'Category', sortable: true },
  { key: 'effective_lga', label: 'LGA', sortable: true },
  { key: 'phone', label: 'Phone', sortable: false },
  { key: 'email', label: 'Email', sortable: false },
  { key: 'latest_declaration_year', label: 'Year of Declaration', sortable: true },
  { key: 'latest_date_submitted', label: 'Date of Submission', sortable: true },
  { key: 'latest_date_sworn_to_court', label: 'Date Sworn to Court', sortable: true },
  { key: 'latest_next_due_date', label: 'Next Due', sortable: true },
  { key: 'latest_verification_status', label: 'Verification Status', sortable: true },
  { key: 'remarks', label: 'Remarks', sortable: false },
  { key: 'status', label: 'Status', sortable: true },
  { key: 'actions', label: 'Actions', sortable: false },
];

const defaultVisibleColumnKeys = [
  'latest_reference_no',
  'full_name',
  'rank',
  'organization_name',
  'latest_declaration_year',
  'latest_date_submitted',
  'latest_date_sworn_to_court',
  'remarks',
  'status',
  'actions',
];

const visibleTableColumns = ref([]);

function updateCategoryFromOrg() {
  const org = organizations.value.find(o => o.id === formData.value.organization_id);
  if (org) {
    formData.value.category = org.category || '';
  }
}

async function loadData() {
  isLoading.value = true;
  try {
    // Load organizations for filter and form
    const orgs = await db.select(
      `SELECT id, name, code, category, lga FROM organizations WHERE deleted_at IS NULL ORDER BY name`
    );
    organizations.value = orgs;

    // Load available years
    const yearRows = await db.select(
      `SELECT DISTINCT declaration_cycle_year FROM declarants WHERE deleted_at IS NULL AND declaration_cycle_year IS NOT NULL ORDER BY declaration_cycle_year DESC`
    );
    years.value = yearRows.map(r => r.declaration_cycle_year).filter(Boolean);

    // Load available LGAs from organizations
    const lgaRows = await db.select(
      `SELECT DISTINCT lga FROM organizations WHERE deleted_at IS NULL AND lga IS NOT NULL AND lga != '' ORDER BY lga`
    );
    availableLgas.value = lgaRows.map(r => r.lga);

    // Build query with latest active (non-void) declaration details
    let sql = `
      SELECT
        d.*,
        o.name as organization_name,
        o.code as organization_code,
        o.lga as organization_lga,
        o.category as organization_category,
        COALESCE(NULLIF(d.lga, ''), o.lga, '') as effective_lga,
        (SELECT COALESCE(dec.reference_no, dec.slip_number)
           FROM declarations dec
          WHERE dec.declarant_id = d.id AND COALESCE(dec.is_void, 0) = 0
          ORDER BY dec.date_submitted DESC, dec.created_at DESC
          LIMIT 1) as latest_reference_no,
        (SELECT strftime('%Y', dec.date_submitted)
           FROM declarations dec
          WHERE dec.declarant_id = d.id AND COALESCE(dec.is_void, 0) = 0
          ORDER BY dec.date_submitted DESC, dec.created_at DESC
          LIMIT 1) as latest_declaration_year,
        (SELECT dec.date_submitted
           FROM declarations dec
          WHERE dec.declarant_id = d.id AND COALESCE(dec.is_void, 0) = 0
          ORDER BY dec.date_submitted DESC, dec.created_at DESC
          LIMIT 1) as latest_date_submitted,
        (SELECT dec.date_sworn_to_court
           FROM declarations dec
          WHERE dec.declarant_id = d.id AND COALESCE(dec.is_void, 0) = 0
          ORDER BY dec.date_submitted DESC, dec.created_at DESC
          LIMIT 1) as latest_date_sworn_to_court,
        COALESCE(
          (SELECT dec.next_due_date
             FROM declarations dec
            WHERE dec.declarant_id = d.id AND COALESCE(dec.is_void, 0) = 0
            ORDER BY dec.date_submitted DESC, dec.created_at DESC
            LIMIT 1),
          d.date_due_for_declaration
        ) as latest_next_due_date,
        (SELECT dec.verification_status
           FROM declarations dec
          WHERE dec.declarant_id = d.id AND COALESCE(dec.is_void, 0) = 0
          ORDER BY dec.date_submitted DESC, dec.created_at DESC
          LIMIT 1) as latest_verification_status
      FROM declarants d
      JOIN organizations o ON o.id = d.organization_id
      WHERE d.deleted_at IS NULL AND o.deleted_at IS NULL
    `;
    const params = [];

    if (searchQuery.value) {
      sql += ` AND (d.full_name LIKE ? OR d.staff_id LIKE ? OR d.phone LIKE ? OR EXISTS (SELECT 1 FROM declarations dec_s WHERE dec_s.declarant_id = d.id AND COALESCE(dec_s.is_void, 0) = 0 AND (dec_s.reference_no LIKE ? OR dec_s.slip_number LIKE ?)))`;
      params.push(`%${searchQuery.value}%`, `%${searchQuery.value}%`, `%${searchQuery.value}%`, `%${searchQuery.value}%`, `%${searchQuery.value}%`);
    }
    if (orgFilter.value) {
      sql += ` AND d.organization_id = ?`;
      params.push(orgFilter.value);
    }
    if (statusFilter.value) {
      sql += ` AND d.status = ?`;
      params.push(statusFilter.value);
    }
    if (cycleFilter.value) {
      sql += ` AND d.declaration_cycle_year = ?`;
      params.push(cycleFilter.value);
    }
    if (categoryFilter.value) {
      sql += ` AND o.category = ?`;
      params.push(categoryFilter.value);
    }
    if (lgaFilter.value) {
      sql += ` AND o.lga = ?`;
      params.push(lgaFilter.value);
    }

    sql += ` ORDER BY d.full_name`;

    const rows = await db.select(sql, params);
    declarants.value = rows;
  } catch (error) {
    console.error('Failed to load declarants:', error);
  } finally {
    isLoading.value = false;
  }
}

function openAddModal() {
  resetForm();
  formData.value.declaration_cycle_year = new Date().getFullYear();
  showAddModal.value = true;
}

function openEditModal(decl) {
  editingDeclarant.value = decl;
  formData.value = {
    organization_id: decl.organization_id,
    full_name: decl.full_name,
    staff_id: decl.staff_id || '',
    rank: decl.rank || '',
    grade_level: decl.grade_level || '',
    department: decl.department || '',
    phone: decl.phone || '',
    email: decl.email || '',
    date_of_assumption: decl.date_of_assumption || '',
    date_due_for_declaration: decl.date_due_for_declaration || '',
    declaration_cycle_year: decl.declaration_cycle_year || new Date().getFullYear(),
    remarks: decl.remarks || '',
    notes: decl.notes || '',
    category: decl.category || '',
    lga: decl.lga || '',
  };
  showEditModal.value = true;
}

function resetForm() {
  formData.value = {
    organization_id: '',
    full_name: '',
    staff_id: '',
    rank: '',
    grade_level: '',
    department: '',
    phone: '',
    email: '',
    date_of_assumption: '',
    date_due_for_declaration: '',
    declaration_cycle_year: new Date().getFullYear(),
    remarks: '',
    notes: '',
    category: '',
    lga: '',
  };
  editingDeclarant.value = null;
  duplicateWarning.value = '';
}

watch(
  () => [formData.value.staff_id, formData.value.full_name, formData.value.organization_id],
  async ([staffId, fullName, orgId]) => {
    duplicateWarning.value = '';
    if (!showAddModal.value && !showEditModal.value) return;
    if (!orgId) return;
    try {
      const excludeId = editingDeclarant.value?.id || '';
      if (staffId && staffId.trim()) {
        const dupStaff = await db.selectOne(
          `SELECT id, full_name FROM declarants WHERE staff_id = ? AND organization_id = ? AND id != ? AND deleted_at IS NULL`,
          [staffId.trim(), orgId, excludeId]
        );
        if (dupStaff) {
          duplicateWarning.value = `Warning: A declarant with Staff ID "${staffId.trim()}" (${dupStaff.full_name}) already exists in this organization.`;
          return;
        }
      }
      if (fullName && fullName.trim()) {
        const dupName = await db.selectOne(
          `SELECT id, staff_id FROM declarants WHERE LOWER(full_name) = LOWER(?) AND organization_id = ? AND id != ? AND deleted_at IS NULL`,
          [fullName.trim(), orgId, excludeId]
        );
        if (dupName) {
          duplicateWarning.value = `Warning: A declarant named "${fullName.trim()}" already exists in this organization${dupName.staff_id ? ' (Staff ID: ' + dupName.staff_id + ')' : ''}.`;
        }
      }
    } catch {
      // non-blocking check
    }
  }
);

async function handleSubmit() {
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const isEdit = !!editingDeclarant.value;

  // Validate required fields
  if (!formData.value.organization_id || !formData.value.full_name) {
    toast.warning('Organization and Full Name are required');
    return;
  }

  try {
    if (isEdit) {
      await db.execute(
        `UPDATE declarants SET
          organization_id = ?, full_name = ?, staff_id = ?, rank = ?, grade_level = ?,
          department = ?, phone = ?, email = ?, date_of_assumption = ?,
          date_due_for_declaration = ?, declaration_cycle_year = ?, remarks = ?, notes = ?, category = ?, lga = ?, updated_at = ?
        WHERE id = ?`,
        [
          formData.value.organization_id,
          formData.value.full_name,
          formData.value.staff_id,
          formData.value.rank,
          formData.value.grade_level,
          formData.value.department,
          formData.value.phone,
          formData.value.email,
          formData.value.date_of_assumption,
          formData.value.date_due_for_declaration,
          formData.value.declaration_cycle_year,
          formData.value.remarks || null,
          formData.value.notes,
          formData.value.category,
          formData.value.lga,
          now,
          editingDeclarant.value.id,
        ]
      );
      await audit.update('declarant', editingDeclarant.value.id, formData.value);
    } else {
      const id = globalThis.crypto.randomUUID();
      await db.execute(
        `INSERT INTO declarants (
          id, organization_id, full_name, staff_id, rank, grade_level,
          department, phone, email, date_of_assumption, date_due_for_declaration,
          declaration_cycle_year, status, remarks, notes, category, lga, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'not_submitted', ?, ?, ?, ?, ?, ?)`,
        [
          id,
          formData.value.organization_id,
          formData.value.full_name,
          formData.value.staff_id,
          formData.value.rank,
          formData.value.grade_level,
          formData.value.department,
          formData.value.phone,
          formData.value.email,
          formData.value.date_of_assumption,
          formData.value.date_due_for_declaration,
          formData.value.declaration_cycle_year,
          formData.value.remarks || null,
          formData.value.notes,
          formData.value.category,
          formData.value.lga,
          now,
          now,
        ]
      );
      await audit.create('declarant', id, formData.value);
    }

    showAddModal.value = false;
    showEditModal.value = false;
    toast.success(isEdit ? 'Declarant updated successfully' : 'Declarant added successfully');
    resetForm();
    await loadData();
  } catch (error) {
    console.error('Failed to save declarant:', error);
    if (error.message?.includes('UNIQUE constraint failed')) {
      toast.error('A declarant with this Staff ID already exists in this organization.');
    } else {
      toast.error('Failed to save declarant: ' + String(error?.message || error));
    }
  }
}

function confirmDelete(declarantId) {
  declarantToDelete.value = declarantId;
  showDeleteConfirm.value = true;
}

async function handleDelete() {
  if (!declarantToDelete.value) return;

  try {
    const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
    await db.execute(
      `UPDATE declarants SET deleted_at = ?, updated_at = ? WHERE id = ?`,
      [now, now, declarantToDelete.value]
    );
    await audit.delete('declarant', declarantToDelete.value);
    showDeleteConfirm.value = false;
    declarantToDelete.value = null;
    toast.success('Declarant deleted');
    await loadData();
  } catch (error) {
    console.error('Failed to delete declarant:', error);
    toast.error('Failed to delete declarant: ' + String(error?.message || error));
  }
}

function viewDeclarant(declarantId) {
  router.push(`/declarants/${declarantId}`);
}

// Excel Import
function handleFileSelect(event) {
  const input = event.target;
  if (input.files && input.files[0]) {
    importFile.value = input.files[0];
    previewImport();
  }
}

async function previewImport() {
  if (!importFile.value || !importTargetOrg.value) return;

  try {
    const data = await importFile.value.arrayBuffer();
    const workbook = XLSX.read(data, { type: 'array' });
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    const json = XLSX.utils.sheet_to_json(worksheet, { defval: '' });

    importPreview.value = json.slice(0, 20).map((row) => ({
      staff_id: String(row['Staff ID'] || row['staff_id'] || '').trim(),
      full_name: String(row['Name'] || row['Full Name'] || row['full_name'] || '').trim(),
      rank: String(row['Rank'] || row['rank'] || '').trim(),
      org_code: String(row['Organization Code'] || row['org_code'] || '').trim().toUpperCase(),
      category: String(row['Category'] || row['category'] || '').trim().toUpperCase(),
      lga: String(row['LGA'] || row['lga'] || '').trim(),
      department: String(row['Department'] || row['department'] || '').trim(),
      phone: String(row['Phone'] || row['phone'] || '').trim(),
      email: String(row['Email'] || row['email'] || '').trim(),
      date_of_assumption: String(row['Date Assumed Office'] || row['Date of Assumption'] || row['date_of_assumption'] || '').trim(),
      remarks: String(row['Remarks'] || row['remarks'] || '').trim(),
    }));
  } catch (error) {
    console.error('Import preview failed:', error);
    toast.error('Failed to read Excel file: ' + String(error?.message || error));
  }
}

async function executeImport() {
  if (!importFile.value) return;

  importResults.value = { success: 0, skipped: 0, errors: [] };

  try {
    const data = await importFile.value.arrayBuffer();
    const workbook = XLSX.read(data, { type: 'array' });
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    const json = XLSX.utils.sheet_to_json(worksheet, { defval: '' });

    const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
    const cycleYear = new Date().getFullYear();
    const orgByCode = new Map(organizations.value.map((o) => [String(o.code || '').toUpperCase(), o]));
    const fallbackOrg = organizations.value.find((o) => o.id === importTargetOrg.value);

    for (let i = 0; i < json.length; i++) {
      const rowNum = i + 2;
      const row = json[i];
      const staffId = String(row['Staff ID'] || row['staff_id'] || '').trim();
      const fullName = String(row['Name'] || row['Full Name'] || row['full_name'] || '').trim();
      const rank = String(row['Rank'] || row['rank'] || '').trim();
      const orgCode = String(row['Organization Code'] || row['org_code'] || '').trim().toUpperCase();
      const rowCategory = String(row['Category'] || row['category'] || '').trim().toUpperCase();
      const rowLga = String(row['LGA'] || row['lga'] || '').trim();
      const gradeLevel = String(row['Grade Level'] || row['grade_level'] || '').trim();
      const department = String(row['Department'] || row['department'] || '').trim();
      const phone = String(row['Phone'] || row['phone'] || '').trim();
      const email = String(row['Email'] || row['email'] || '').trim();
      const dateAssumption = String(row['Date Assumed Office'] || row['Date of Assumption'] || row['date_of_assumption'] || '').trim();
      const remarks = String(row['Remarks'] || row['remarks'] || '').trim();

      const resolvedOrg = (orgCode && orgByCode.get(orgCode)) || fallbackOrg;

      if (!fullName) {
        importResults.value.errors.push(`Row ${rowNum}: Missing Name`);
        continue;
      }
      if (!resolvedOrg) {
        importResults.value.errors.push(`Row ${rowNum}: Unknown Organization Code "${orgCode || '(blank)'}" and no Target Organization selected`);
        continue;
      }
      if (rowCategory && !['LGPO', 'SPO', 'FPO'].includes(rowCategory)) {
        importResults.value.errors.push(`Row ${rowNum}: Invalid Category "${rowCategory}" (must be LGPO, SPO, or FPO)`);
        continue;
      }
      if (dateAssumption && !isValidIsoDate(dateAssumption)) {
        importResults.value.errors.push(`Row ${rowNum}: Invalid Date Assumed Office "${dateAssumption}" (expected YYYY-MM-DD)`);
        continue;
      }

      if (skipDuplicates.value) {
        if (staffId) {
          const existing = await db.selectOne(
            `SELECT id FROM declarants WHERE organization_id = ? AND staff_id = ? AND deleted_at IS NULL`,
            [resolvedOrg.id, staffId]
          );
          if (existing) {
            importResults.value.skipped++;
            importResults.value.errors.push(`Row ${rowNum}: Duplicate Staff ID "${staffId}" (${fullName})`);
            continue;
          }
        } else {
          const existingName = await db.selectOne(
            `SELECT id FROM declarants WHERE organization_id = ? AND LOWER(full_name) = LOWER(?) AND deleted_at IS NULL`,
            [resolvedOrg.id, fullName]
          );
          if (existingName) {
            importResults.value.skipped++;
            importResults.value.errors.push(`Row ${rowNum}: Duplicate Name "${fullName}" in ${resolvedOrg.name}`);
            continue;
          }
        }
      }

      const id = globalThis.crypto.randomUUID();
      await db.execute(
        `INSERT INTO declarants (
          id, organization_id, full_name, staff_id, rank, grade_level,
          department, phone, email, date_of_assumption, declaration_cycle_year, status,
          remarks, notes, category, lga, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'not_submitted', ?, ?, ?, ?, ?, ?)`,
        [
          id,
          resolvedOrg.id,
          fullName,
          staffId,
          rank,
          gradeLevel,
          department,
          phone,
          email,
          dateAssumption || null,
          cycleYear,
          remarks || null,
          `Imported via Excel on ${now}`,
          rowCategory || resolvedOrg.category || null,
          rowLga || resolvedOrg.lga || null,
          now,
          now,
        ]
      );
      importResults.value.success++;
    }

    await audit.import('declarant', importResults.value.success, {
      organization_id: importTargetOrg.value || 'from_org_code',
      skipped: importResults.value.skipped,
    });

    toast.success(`Imported ${importResults.value.success} declarants (${importResults.value.skipped} skipped)`);
    showImportResults.value = true;
    importFile.value = null;
    importPreview.value = [];
    importTargetOrg.value = '';
    await loadData();
  } catch (error) {
    console.error('Import failed:', error);
    toast.error('Import failed: ' + String(error?.message || error));
  }
}

async function downloadTemplate() {
  const headers = [
    'Staff ID',
    'Name',
    'Rank',
    'Organization Code',
    'Category',
    'LGA',
    'Department',
    'Phone',
    'Email',
    'Date Assumed Office',
    'Remarks',
  ];
  const sample = [
    'STF-1001',
    'Ibrahim Danladi',
    'Director',
    'MOH',
    'SPO',
    'Lafia',
    'Administration',
    '08031234567',
    'ibrahim@mda.gov.ng',
    '2020-05-15',
    'Original affidavit sighted',
  ];
  const instructions = [
    ['CCB Declarants Import Instructions'],
    ['Column', 'Required', 'Format / Notes'],
    ['Staff ID', 'Optional', 'Unique within organization (used for duplicate detection)'],
    ['Name', 'Yes', 'Full name of the public officer'],
    ['Rank', 'Optional', 'Official rank or designation (e.g. Director, Principal Officer)'],
    ['Organization Code', 'Optional*', 'Short uppercase MDA code (e.g. MOH, NYSC, LAFIA). If blank, Target Organization selected in modal is used.'],
    ['Category', 'Optional', 'One of: LGPO, SPO, FPO (defaults to organization category if blank)'],
    ['LGA', 'Optional', 'Local Government Area (required for LGPO)'],
    ['Department', 'Optional', 'Department or unit'],
    ['Phone', 'Optional', 'Phone number'],
    ['Email', 'Optional', 'Email address'],
    ['Date Assumed Office', 'Optional', 'YYYY-MM-DD (e.g. 2020-05-15)'],
    ['Remarks', 'Optional', 'Official remarks displayed in the register'],
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([headers, sample]);
  const wsInst = XLSX.utils.aoa_to_sheet(instructions);
  XLSX.utils.book_append_sheet(wb, ws, 'Declarants');
  XLSX.utils.book_append_sheet(wb, wsInst, 'Instructions');
  await saveWorkbook(wb, 'Declarants_Import_Template.xlsx');
}

async function exportDefaulters() {
  const defaulters = declarants.value.filter(d => d.status === 'not_submitted');
  if (defaulters.length === 0) {
    toast.warning('No defaulters to export');
    return;
  }

  const data = defaulters.map(d => ({
    'Reference No.': d.latest_reference_no || '',
    'Staff ID': d.staff_id || '',
    'Name': d.full_name,
    'Rank': d.rank || '',
    'Department': d.department || '',
    'Organization': d.organization_name,
    'Category': d.organization_category || '',
    'LGA': d.effective_lga || '',
    'Phone': d.phone || '',
    'Email': d.email || '',
    'Due Date': d.date_due_for_declaration || '',
    'Remarks': d.remarks || '',
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(data);
  XLSX.utils.book_append_sheet(wb, ws, 'Defaulters');
  await saveWorkbook(wb, `Defaulters_Export_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

async function exportAllDeclarants() {
  if (declarants.value.length === 0) {
    toast.warning('No declarants to export');
    return;
  }

  const data = declarants.value.map(d => ({
    'Reference No.': d.latest_reference_no || '',
    'Staff ID': d.staff_id || '',
    'Name': d.full_name,
    'Rank': d.rank || '',
    'Department': d.department || '',
    'Organization': d.organization_name,
    'Category': d.organization_category || '',
    'LGA': d.effective_lga || '',
    'Phone': d.phone || '',
    'Email': d.email || '',
    'Year of Declaration': d.latest_declaration_year || '',
    'Date of Submission': d.latest_date_submitted || '',
    'Date Sworn to Court': d.latest_date_sworn_to_court || '',
    'Next Due': d.latest_next_due_date || '',
    'Verification Status': d.latest_verification_status ? formatStatusLabel(d.latest_verification_status) : '',
    'Remarks': d.remarks || '',
    'Status': formatStatusLabel(d.status),
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(data);
  XLSX.utils.book_append_sheet(wb, ws, 'All Declarants');
  await saveWorkbook(wb, `All_Declarants_Export_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

function getDeclarantCellText(row, key) {
  switch (key) {
    case 'latest_reference_no': return row.latest_reference_no || '—';
    case 'staff_id': return row.staff_id || '—';
    case 'full_name': return row.full_name || '—';
    case 'rank': return row.rank || '—';
    case 'organization_name': return row.organization_name || '—';
    case 'department': return row.department || '—';
    case 'organization_category': return row.organization_category || '—';
    case 'effective_lga': return row.effective_lga || '—';
    case 'phone': return row.phone || '—';
    case 'email': return row.email || '—';
    case 'latest_declaration_year': return row.latest_declaration_year || '—';
    case 'latest_date_submitted': return formatDate(row.latest_date_submitted);
    case 'latest_date_sworn_to_court': return formatDate(row.latest_date_sworn_to_court);
    case 'latest_next_due_date': return formatDate(row.latest_next_due_date);
    case 'latest_verification_status': return row.latest_verification_status ? formatStatusLabel(row.latest_verification_status) : '—';
    case 'remarks': return row.remarks || '—';
    case 'status': return formatStatusLabel(row.status);
    default: return row[key] || '—';
  }
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function printDeclarantsList() {
  if (declarants.value.length === 0) {
    toast.warning('No declarants to print');
    return;
  }
  const cols = (visibleTableColumns.value.length > 0 ? visibleTableColumns.value : columns).filter(
    (c) => c.key !== 'actions'
  );
  const officeName = settingsStore.officeName || settingsStore.settings?.office_name || 'Code of Conduct Bureau';
  const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });

  const headerCells = cols.map((c) => `<th>${escapeHtml(c.label)}</th>`).join('');
  const bodyRows = declarants.value
    .map(
      (row) =>
        `<tr>${cols.map((c) => `<td>${escapeHtml(getDeclarantCellText(row, c.key))}</td>`).join('')}</tr>`
    )
    .join('');

  const html = `
    <div class="print-header">
      <h1>CODE OF CONDUCT BUREAU</h1>
      <p>${escapeHtml(officeName)}</p>
      <p><strong>Declarants Register</strong> — ${today} (${declarants.value.length} records · ${cols.length} columns)</p>
    </div>
    <table><thead><tr>${headerCells}</tr></thead><tbody>${bodyRows}</tbody></table>
    <div class="print-footer">
      <span>${escapeHtml(officeName)} · Total: ${declarants.value.length}</span>
      <span>Generated: ${today} by ${escapeHtml(authStore.user?.full_name || 'System')}</span>
    </div>
  `;

  await printHtml({ html, orientation: 'landscape' });
}

function getStatusClass(status) {
  switch (status) {
    case 'submitted': return 'bg-status-submitted-bg text-status-submitted-text';
    case 'verified': return 'bg-status-verified-bg text-status-verified-text';
    case 'not_submitted': return 'bg-status-not_submitted-bg text-status-not_submitted-text';
    case 'overdue': return 'bg-status-overdue-bg text-status-overdue-text';
    case 'queried': return 'bg-status-queried-bg text-status-queried-text';
    case 'cleared': return 'bg-status-cleared-bg text-status-cleared-text';
    default: return 'bg-gray-100 text-gray-600';
  }
}

function formatDate(dateStr) {
  if (!dateStr) return '—';
  return new Date(dateStr + 'T00:00:00').toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

onMounted(() => {
  if (route.query.search) searchQuery.value = String(route.query.search);
  if (route.query.status) statusFilter.value = String(route.query.status);
  loadData();
});
</script>

<template>
  <div class="p-6 space-y-6">
    <!-- Header -->
    <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold text-text-primary">Declarants</h1>
        <p class="text-text-secondary mt-1">Manage public officers for asset declaration</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button v-if="canManage" @click="openAddModal" class="btn-primary flex items-center gap-2">
          <Plus class="w-4 h-4" />
          Add Declarant
        </button>
        <button v-if="canManage" @click="showImportModal = true" class="btn-secondary flex items-center gap-2">
          <Upload class="w-4 h-4" />
          Import Excel
        </button>
        <button @click="exportDefaulters" class="btn-secondary flex items-center gap-2">
          <Download class="w-4 h-4" />
          Export Defaulters
        </button>
        <button @click="printDeclarantsList" class="btn-secondary flex items-center gap-2">
          <Printer class="w-4 h-4" />
          Print
        </button>
        <button @click="exportAllDeclarants" class="btn-secondary flex items-center gap-2">
          <FileSpreadsheet class="w-4 h-4" />
          Export All
        </button>
      </div>
    </div>

    <!-- Filters -->
    <div class="card p-4">
      <div class="flex flex-col sm:flex-row gap-4">
        <div class="relative flex-1 min-w-[200px]">
          <Search class="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-text-secondary" />
          <input
            v-model="searchQuery"
            @keyup.enter="loadData"
            type="text"
            placeholder="Ref no, name, staff ID..."
            class="input-field pl-10"
          />
        </div>
        <select v-model="orgFilter" @change="loadData" class="input-field w-56">
          <option value="">All Organizations</option>
          <option v-for="o in organizations" :key="o.id" :value="o.id">{{ o.name }}</option>
        </select>
        <select v-model="statusFilter" @change="loadData" class="input-field w-40">
          <option value="">All Status</option>
          <option value="not_submitted">Not Submitted</option>
          <option value="submitted">Submitted</option>
          <option value="verified">Verified</option>
          <option value="queried">Queried</option>
          <option value="cleared">Cleared</option>
        </select>
        <select v-model="cycleFilter" @change="loadData" class="input-field w-36">
          <option value="">All Years</option>
          <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
        </select>
        <select v-model="categoryFilter" @change="loadData" class="input-field w-36">
          <option value="">All Categories</option>
          <option value="LGPO">LGPO</option>
          <option value="SPO">SPO</option>
          <option value="FPO">FPO</option>
        </select>
        <select v-model="lgaFilter" @change="loadData" class="input-field w-40">
          <option value="">All LGAs</option>
          <option v-for="lga in availableLgas" :key="lga" :value="lga">{{ lga }}</option>
        </select>
      </div>
    </div>

    <!-- Table -->
    <div class="card">
      <DataTable
        table-key="declarants"
        :default-visible-keys="defaultVisibleColumnKeys"
        :locked-keys="['full_name', 'actions']"
        :columns="columns"
        :data="declarants"
        :loading="isLoading"
        :empty-message="'No declarants found'"
        :empty-icon="Users"
        :row-key="'id'"
        :hoverable="true"
        :striped="true"
        @update:visible-columns="visibleTableColumns = $event"
      >
        <template #latest_reference_no="{ row }">
          <span class="font-mono text-xs text-primary font-medium">{{ row.latest_reference_no || '—' }}</span>
        </template>
        <template #department="{ row }">
          <span>{{ row.department || '—' }}</span>
        </template>
        <template #staff_id="{ row }">
          <span class="font-mono text-xs text-text-secondary">{{ row.staff_id || '—' }}</span>
        </template>
        <template #rank="{ row }">
          <span>{{ row.rank || '—' }}</span>
        </template>
        <template #organization_name="{ row }">
          <span>{{ row.organization_name }}</span>
        </template>
        <template #organization_category="{ row }">
          <span>{{ row.organization_category || '—' }}</span>
        </template>
        <template #effective_lga="{ row }">
          <span>{{ row.effective_lga || '—' }}</span>
        </template>
        <template #phone="{ row }">
          <span>{{ row.phone || '—' }}</span>
        </template>
        <template #email="{ row }">
          <span class="text-xs">{{ row.email || '—' }}</span>
        </template>
        <template #latest_declaration_year="{ row }">
          <span>{{ row.latest_declaration_year || '—' }}</span>
        </template>
        <template #latest_date_submitted="{ row }">
          <span>{{ formatDate(row.latest_date_submitted) }}</span>
        </template>
        <template #latest_date_sworn_to_court="{ row }">
          <span>{{ formatDate(row.latest_date_sworn_to_court) }}</span>
        </template>
        <template #latest_next_due_date="{ row }">
          <span>{{ formatDate(row.latest_next_due_date) }}</span>
        </template>
        <template #latest_verification_status="{ row }">
          <span v-if="row.latest_verification_status" class="status-pill bg-gray-100 text-gray-700">
            {{ formatStatusLabel(row.latest_verification_status) }}
          </span>
          <span v-else>—</span>
        </template>
        <template #remarks="{ row }">
          <span
            v-if="row.remarks"
            class="block max-w-[180px] truncate text-xs text-text-secondary"
            :title="row.remarks"
          >{{ row.remarks }}</span>
          <span v-else class="text-text-secondary">—</span>
        </template>
        <template #status="{ row }">
          <span :class="['status-pill', getStatusClass(row.status)]">
            {{ formatStatusLabel(row.status) }}
          </span>
        </template>
        <template #actions="{ row }">
          <div class="flex items-center gap-1">
            <button
              @click="viewDeclarant(row.id)"
              class="btn-ghost p-1.5 text-text-secondary hover:text-primary"
              title="View"
            >
              <Eye class="w-4 h-4" />
            </button>
            <button
              v-if="canManage"
              @click="openEditModal(row)"
              class="btn-ghost p-1.5 text-text-secondary hover:text-blue-600"
              title="Edit"
            >
              <Edit class="w-4 h-4" />
            </button>
            <button
              v-if="canManage"
              @click="confirmDelete(row.id)"
              class="btn-ghost p-1.5 text-text-secondary hover:text-red-600"
              title="Delete"
            >
              <Trash2 class="w-4 h-4" />
            </button>
          </div>
        </template>
      </DataTable>
    </div>

    <!-- Add/Edit Modal -->
    <Modal v-model="showAddModal" title="Add Declarant" size="lg">
      <form @submit.prevent="handleSubmit" id="declarant-add-form" class="space-y-4">
        <div v-if="duplicateWarning" class="p-3 bg-amber-50 border border-amber-300 rounded-lg text-amber-800 text-sm flex items-center gap-2">
          <AlertTriangle class="w-4 h-4 flex-shrink-0" />
          <span>{{ duplicateWarning }}</span>
        </div>
        <div>
          <label class="label-field">Organization *</label>
          <select v-model="formData.organization_id" class="input-field" required @change="updateCategoryFromOrg">
            <option value="">Select Organization</option>
            <option v-for="o in organizations" :key="o.id" :value="o.id">{{ o.name }}</option>
          </select>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label class="label-field">Full Name *</label>
            <input v-model="formData.full_name" type="text" class="input-field" required placeholder="John Doe" />
          </div>
          <div>
            <label class="label-field">Staff ID</label>
            <input v-model="formData.staff_id" type="text" class="input-field" placeholder="e.g. STF-001" />
          </div>
          <div>
            <label class="label-field">Rank</label>
            <input v-model="formData.rank" type="text" class="input-field" placeholder="e.g. Director" />
          </div>
          <div>
            <label class="label-field">Grade Level</label>
            <input v-model="formData.grade_level" type="text" class="input-field" placeholder="e.g. GL 15" />
          </div>
          <div>
            <label class="label-field">Department</label>
            <input v-model="formData.department" type="text" class="input-field" placeholder="e.g. Finance" />
          </div>
          <div>
            <label class="label-field">Phone</label>
            <input v-model="formData.phone" type="tel" class="input-field" placeholder="+234..." />
          </div>
          <div>
            <label class="label-field">Email</label>
            <input v-model="formData.email" type="email" class="input-field" placeholder="john.doe@mda.gov.ng" />
          </div>
          <div>
            <label class="label-field">Date of Assumption</label>
            <input v-model="formData.date_of_assumption" type="date" class="input-field" />
          </div>
          <div>
            <label class="label-field">Due Date</label>
            <input v-model="formData.date_due_for_declaration" type="date" class="input-field" />
          </div>
          <div>
            <label class="label-field">Cycle Year *</label>
            <input v-model.number="formData.declaration_cycle_year" type="number" class="input-field" min="2020" max="2030" required />
          </div>
          <div v-if="formData.category === 'LGPO'">
            <label class="label-field">LGA *</label>
            <input v-model="formData.lga" type="text" class="input-field" required placeholder="Local Government Area (e.g. LAFIA)" />
            <p class="text-xs text-text-secondary mt-1">Required for LGPO category. Used in reference format.</p>
          </div>
          <div v-else>
            <label class="label-field">LGA</label>
            <input v-model="formData.lga" type="text" class="input-field" placeholder="Local Government Area (optional)" />
          </div>
        </div>

        <div>
          <label class="label-field">Remarks</label>
          <textarea v-model="formData.remarks" rows="2" class="input-field" placeholder="Official remarks shown in register" />
        </div>

        <div>
          <label class="label-field">Notes</label>
          <textarea v-model="formData.notes" rows="2" class="input-field" placeholder="Internal notes" />
        </div>
      </form>

      <template #footer>
        <button type="button" @click="showAddModal = false" class="btn-secondary">Cancel</button>
        <button type="submit" form="declarant-add-form" class="btn-primary">
          <Plus class="w-4 h-4 mr-1" />
          Save Declarant
        </button>
      </template>
    </Modal>

    <Modal v-model="showEditModal" title="Edit Declarant" size="lg">
      <form @submit.prevent="handleSubmit" id="declarant-edit-form" class="space-y-4">
        <div>
          <label class="label-field">Organization *</label>
          <select v-model="formData.organization_id" class="input-field" required>
            <option value="">Select Organization</option>
            <option v-for="o in organizations" :key="o.id" :value="o.id">{{ o.name }}</option>
          </select>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label class="label-field">Full Name *</label>
            <input v-model="formData.full_name" type="text" class="input-field" required />
          </div>
          <div>
            <label class="label-field">Staff ID</label>
            <input v-model="formData.staff_id" type="text" class="input-field" />
          </div>
          <div>
            <label class="label-field">Rank</label>
            <input v-model="formData.rank" type="text" class="input-field" />
          </div>
          <div>
            <label class="label-field">Grade Level</label>
            <input v-model="formData.grade_level" type="text" class="input-field" />
          </div>
          <div>
            <label class="label-field">Department</label>
            <input v-model="formData.department" type="text" class="input-field" />
          </div>
          <div>
            <label class="label-field">Phone</label>
            <input v-model="formData.phone" type="tel" class="input-field" />
          </div>
          <div>
            <label class="label-field">Email</label>
            <input v-model="formData.email" type="email" class="input-field" />
          </div>
          <div>
            <label class="label-field">Date of Assumption</label>
            <input v-model="formData.date_of_assumption" type="date" class="input-field" />
          </div>
          <div>
            <label class="label-field">Due Date</label>
            <input v-model="formData.date_due_for_declaration" type="date" class="input-field" />
          </div>
          <div>
            <label class="label-field">Cycle Year *</label>
            <input v-model.number="formData.declaration_cycle_year" type="number" class="input-field" min="2020" max="2030" required />
          </div>
          <div v-if="formData.category === 'LGPO'">
            <label class="label-field">LGA *</label>
            <input v-model="formData.lga" type="text" class="input-field" required placeholder="Local Government Area (e.g. LAFIA)" />
            <p class="text-xs text-text-secondary mt-1">Required for LGPO category. Used in reference format.</p>
          </div>
          <div v-else>
            <label class="label-field">LGA</label>
            <input v-model="formData.lga" type="text" class="input-field" placeholder="Local Government Area (optional)" />
          </div>
        </div>

        <div>
          <label class="label-field">Remarks</label>
          <textarea v-model="formData.remarks" rows="2" class="input-field" placeholder="Official remarks shown in register" />
        </div>

        <div>
          <label class="label-field">Notes</label>
          <textarea v-model="formData.notes" rows="2" class="input-field" />
        </div>
      </form>

      <template #footer>
        <button type="button" @click="showEditModal = false" class="btn-secondary">Cancel</button>
        <button type="submit" form="declarant-edit-form" class="btn-primary">
          <Edit class="w-4 h-4 mr-1" />
          Update Declarant
        </button>
      </template>
    </Modal>

    <!-- Import Modal -->
    <Modal v-model="showImportModal" title="Import Declarants from Excel" size="lg">
      <div class="space-y-4">
        <div>
          <p class="text-sm text-text-secondary mb-3">Download the template, fill in declarant data, then upload.</p>
          <button @click="downloadTemplate" class="btn-ghost flex items-center gap-2 text-sm">
            <FileSpreadsheet class="w-4 h-4" />
            Download Template
          </button>
        </div>

        <div class="border-t border-border pt-4">
          <div>
            <label class="label-field">Target Organization *</label>
            <select v-model="importTargetOrg" class="input-field" required @change="previewImport">
              <option value="">Select Organization</option>
              <option v-for="o in organizations" :key="o.id" :value="o.id">{{ o.name }}</option>
            </select>
          </div>

          <div class="mt-3">
            <label class="label-field">Excel File (.xlsx, .xls, .csv) *</label>
            <input
              type="file"
              @change="handleFileSelect"
              accept=".xlsx,.xls,.csv"
              class="input-field"
              required
            />
          </div>

          <label class="flex items-center gap-2 text-sm text-text-primary mt-3 cursor-pointer">
            <input type="checkbox" v-model="skipDuplicates" class="w-4 h-4 rounded border-border text-primary" />
            Skip duplicates (matching Staff ID or Full Name in target organization)
          </label>

          <div v-if="importPreview.length > 0" class="mt-4">
            <p class="text-sm font-medium text-text-primary mb-2">Preview (first 20 rows):</p>
            <div class="max-h-48 overflow-auto border border-border rounded-lg">
              <table class="table text-xs">
                <thead>
                  <tr>
                    <th>Staff ID</th>
                    <th>Name</th>
                    <th>Rank</th>
                    <th>Org Code</th>
                    <th>Department</th>
                    <th>Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(row, i) in importPreview" :key="i">
                    <td>{{ row.staff_id }}</td>
                    <td>{{ row.full_name }}</td>
                    <td>{{ row.rank }}</td>
                    <td>{{ row.org_code }}</td>
                    <td>{{ row.department }}</td>
                    <td>{{ row.remarks }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div v-if="showImportResults" class="p-4 bg-green-50 border border-green-200 rounded-lg">
          <h4 class="font-medium text-green-800 mb-2">Import Complete</h4>
          <div class="grid grid-cols-3 gap-4 text-sm">
            <div class="text-center">
              <p class="text-2xl font-bold text-green-600">{{ importResults.success }}</p>
              <p class="text-green-700">Imported</p>
            </div>
            <div class="text-center">
              <p class="text-2xl font-bold text-amber-600">{{ importResults.skipped }}</p>
              <p class="text-amber-700">Skipped (Duplicates)</p>
            </div>
            <div class="text-center">
              <p class="text-2xl font-bold text-red-600">{{ importResults.errors.length }}</p>
              <p class="text-red-700">Errors</p>
            </div>
          </div>
          <div v-if="importResults.errors.length > 0" class="mt-3 max-h-32 overflow-auto text-xs text-red-700">
            <p v-for="err in importResults.errors" :key="err" class="font-mono">{{ err }}</p>
          </div>
        </div>
      </div>

      <template #footer>
        <button type="button" @click="showImportModal = false; showImportResults = false; importFile = null; importPreview = []; importTargetOrg = ''" class="btn-secondary">Cancel</button>
        <button
          v-if="!showImportResults"
          @click="executeImport"
          :disabled="!importFile"
          class="btn-primary"
        >
          <Upload class="w-4 h-4 mr-1" />
          Import
        </button>
        <button v-else @click="showImportModal = false; showImportResults = false; importFile = null; importPreview = []; importTargetOrg = ''" class="btn-primary">Done</button>
      </template>
    </Modal>

    <!-- Delete Confirm Modal -->
    <Modal v-model="showDeleteConfirm" title="Delete Declarant" size="sm">
      <p class="text-text-secondary">Are you sure you want to delete this declarant? This will soft-delete the record.</p>
      <template #footer>
        <button @click="showDeleteConfirm = false" class="btn-secondary">Cancel</button>
        <button @click="handleDelete" class="btn-danger">Delete</button>
      </template>
    </Modal>
  </div>
</template>