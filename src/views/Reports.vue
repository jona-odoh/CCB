<script setup>
import { ref, onMounted, computed } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { db } from '@/services/db';
import { audit } from '@/services/audit';
import * as XLSX from 'xlsx';
import DataTable from '@/components/DataTable.vue';
import Modal from '@/components/Modal.vue';
import { toast } from '@/composables/useToast';
import { formatStatusLabel, formatTypeLabel } from '@/utils/labels';
import { printHtml } from '@/services/print';
import { saveWorkbook } from '@/services/files';
import {
  Building2,
  Download,
  FileSpreadsheet,
  Printer,
  Search,
  Filter,
  ChevronDown,
  ChevronUp,
  BarChart2,
  Users,
  AlertTriangle,
  Calendar,
  ClipboardList,
  CheckCircle2,
  Activity,
  FileText,
  TrendingUp,
  PieChart,
  LayoutDashboard,
} from 'lucide-vue-next';
import { useSettingsStore } from '@/stores/settings';

const router = useRouter();
const authStore = useAuthStore();
const settingsStore = useSettingsStore();
const canManage = computed(() => authStore.isAdmin || authStore.isDirector);

const isLoading = ref(false);
const activeReport = ref('compliance'); // compliance, declarations, defaulters, visits, activities, summary
const dateFrom = ref('');
const dateTo = ref('');
const orgFilter = ref('');
const categoryFilter = ref('');
const lgaFilter = ref('');
const organizations = ref([]);
const availableLgas = ref([]);
const reportData = ref([]);
const chartData = ref(null);

const reportTypes = [
  { id: 'compliance', label: 'MDA Compliance Report', icon: BarChart2, desc: 'Compliance rate by organization with bar chart' },
  { id: 'declarations', label: 'Declarations Received', icon: FileText, desc: 'All declarations received in date range' },
  { id: 'defaulters', label: 'Defaulters List', icon: AlertTriangle, desc: 'Officers who failed to submit their declaration' },
  { id: 'declaration_due', label: 'Declaration Due (4-Year)', icon: Calendar, desc: 'Declarants due to submit a fresh declaration' },
  { id: 'asset_verification', label: 'Asset Verification', icon: CheckCircle2, desc: 'Officers verify assets declared by public officers' },
  { id: 'visits', label: 'Visits Report', icon: Activity, desc: 'Compliance visits conducted and scheduled' },
  { id: 'activities', label: 'Activities Report', icon: ClipboardList, desc: 'CCB activities, trainings, meetings' },
  { id: 'summary', label: 'Executive Summary', icon: LayoutDashboard, desc: 'High-level overview for management' },
];

async function loadFilters() {
  try {
    const orgs = await db.select(
      `SELECT id, name, category, lga FROM organizations WHERE deleted_at IS NULL ORDER BY name`
    );
    organizations.value = orgs;

    const lgaRows = await db.select(
      `SELECT DISTINCT lga FROM organizations WHERE deleted_at IS NULL AND lga IS NOT NULL AND lga != '' ORDER BY lga`
    );
    availableLgas.value = lgaRows.map(r => r.lga);

    // Default date range: current year
    const year = new Date().getFullYear();
    dateFrom.value = `${year}-01-01`;
    dateTo.value = `${year}-12-31`;
  } catch (error) {
    console.error('Failed to load filters:', error);
  }
}

async function generateReport() {
  isLoading.value = true;
  try {
    let sql = '';
    let params = [];
    let chart = null;

    switch (activeReport.value) {
      case 'compliance': {
        sql = `
          SELECT
            o.id,
            o.name,
            o.category,
            o.lga,
            COUNT(d.id) as total_declarants,
            SUM(CASE WHEN d.status = 'submitted' THEN 1 ELSE 0 END) as submitted_count,
            SUM(CASE WHEN d.status = 'verified' THEN 1 ELSE 0 END) as verified_count,
            SUM(CASE WHEN d.status = 'not_submitted' THEN 1 ELSE 0 END) as not_submitted_count,
            CASE WHEN COUNT(d.id) > 0
              THEN ROUND(SUM(CASE WHEN d.status IN ('submitted', 'verified') THEN 1 ELSE 0 END) * 100.0 / COUNT(d.id), 1)
              ELSE 0 END as compliance_rate
          FROM organizations o
          LEFT JOIN declarants d ON d.organization_id = o.id AND d.deleted_at IS NULL
          WHERE o.deleted_at IS NULL
        `;
        if (orgFilter.value) {
          sql += ` AND o.id = ?`;
          params.push(orgFilter.value);
        }
        if (categoryFilter.value) {
          sql += ` AND o.category = ?`;
          params.push(categoryFilter.value);
        }
        if (lgaFilter.value) {
          sql += ` AND o.lga = ?`;
          params.push(lgaFilter.value);
        }
        sql += ` GROUP BY o.id, o.name, o.category, o.lga
                 ORDER BY compliance_rate ASC, total_declarants DESC`;
        
        const rows = await db.select(sql, params);
        reportData.value = rows;
        
        // Chart data
        chart = {
          labels: rows.slice(0, 15).map(r => r.name.length > 30 ? r.name.substring(0, 30) + '...' : r.name),
          datasets: [
            {
              label: 'Compliance Rate (%)',
              data: rows.slice(0, 15).map(r => r.compliance_rate),
              backgroundColor: rows.slice(0, 15).map(r => 
                r.compliance_rate >= 80 ? '#22c55e' : r.compliance_rate >= 50 ? '#f59e0b' : '#ef4444'
              ),
            }
          ]
        };
        break;
      }

      case 'declarations': {
        sql = `
          SELECT
            dec.id,
            dec.reference_no,
            dec.declaration_type,
            dec.date_submitted,
            dec.received_by_name,
            dec.verification_status,
            dec.next_due_date,
            d.full_name as declarant_name,
            d.staff_id,
            o.name as organization_name,
            o.category,
            o.lga
          FROM declarations dec
          JOIN declarants d ON d.id = dec.declarant_id
          JOIN organizations o ON o.id = dec.organization_id
          WHERE dec.date_submitted >= ? AND dec.date_submitted <= ?
            AND COALESCE(dec.is_void, 0) = 0
            AND d.deleted_at IS NULL AND o.deleted_at IS NULL
        `;
        params = [dateFrom.value, dateTo.value];
        if (orgFilter.value) {
          sql += ` AND dec.organization_id = ?`;
          params.push(orgFilter.value);
        }
        if (categoryFilter.value) {
          sql += ` AND o.category = ?`;
          params.push(categoryFilter.value);
        }
        if (lgaFilter.value) {
          sql += ` AND o.lga = ?`;
          params.push(lgaFilter.value);
        }
        sql += ` ORDER BY dec.date_submitted DESC`;
        
        const declRows = await db.select(sql, params);
        reportData.value = declRows;
        
        // Chart by type
        const typeCounts = {};
        reportData.value.forEach(r => {
          const label = formatTypeLabel(r.declaration_type);
          typeCounts[label] = (typeCounts[label] || 0) + 1;
        });
        chart = {
          labels: Object.keys(typeCounts),
          datasets: [{
            label: 'Count',
            data: Object.values(typeCounts),
            backgroundColor: ['#3b82f6', '#22c55e', '#f59e0b'],
          }]
        };
        break;
      }

      case 'defaulters': {
        sql = `
          SELECT
            d.*,
            o.name as organization_name,
            o.category as organization_category,
            o.lga as organization_lga,
            (
              SELECT MAX(date_submitted)
              FROM declarations decl
              WHERE decl.declarant_id = d.id
                AND COALESCE(decl.is_void, 0) = 0
            ) as last_declaration_date
          FROM declarants d
          JOIN organizations o ON o.id = d.organization_id
          WHERE d.deleted_at IS NULL AND o.deleted_at IS NULL
            AND d.date_due_for_declaration IS NOT NULL
            AND d.date_due_for_declaration != ''
            AND d.date_due_for_declaration <= date('now')
            AND (
              d.status = 'not_submitted'
              OR NOT EXISTS (
                SELECT 1 FROM declarations dec2
                WHERE dec2.declarant_id = d.id
                  AND COALESCE(dec2.is_void, 0) = 0
                  AND dec2.next_due_date IS NOT NULL
                  AND dec2.next_due_date > date('now')
              )
            )
        `;
        params = [];
        if (orgFilter.value) {
          sql += ` AND d.organization_id = ?`;
          params.push(orgFilter.value);
        }
        if (categoryFilter.value) {
          sql += ` AND o.category = ?`;
          params.push(categoryFilter.value);
        }
        if (lgaFilter.value) {
          sql += ` AND o.lga = ?`;
          params.push(lgaFilter.value);
        }
        sql += ` ORDER BY o.name, d.full_name`;
        
        const defRows = await db.select(sql, params);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        
        reportData.value = defRows.map(d => ({
          ...d,
          days_overdue: d.date_due_for_declaration
            ? Math.max(0, Math.floor((today - new Date(d.date_due_for_declaration + 'T00:00:00')) / (1000 * 60 * 60 * 24)))
            : 0,
        }));
        
        // Chart by category
        const catCounts = {};
        reportData.value.forEach(r => {
          const cat = r.organization_category || 'Unknown';
          catCounts[cat] = (catCounts[cat] || 0) + 1;
        });
        chart = {
          labels: Object.keys(catCounts),
          datasets: [{
            label: 'Defaulters',
            data: Object.values(catCounts),
            backgroundColor: ['#ef4444', '#f97316', '#f59e0b'],
          }]
        };
        break;
      }

      case 'declaration_due': {
        const dueExpr = `COALESCE(
          (SELECT dec.next_due_date
             FROM declarations dec
            WHERE dec.declarant_id = d.id AND COALESCE(dec.is_void, 0) = 0
            ORDER BY dec.date_submitted DESC, dec.created_at DESC
            LIMIT 1),
          d.date_due_for_declaration
        )`;
        sql = `
          SELECT
            (SELECT COALESCE(dec.reference_no, dec.slip_number)
               FROM declarations dec
              WHERE dec.declarant_id = d.id AND COALESCE(dec.is_void, 0) = 0
              ORDER BY dec.date_submitted DESC, dec.created_at DESC
              LIMIT 1) as latest_reference_no,
            d.full_name,
            d.staff_id,
            d.rank,
            o.name as organization_name,
            o.category as category,
            o.lga as lga,
            (SELECT dec.date_submitted
               FROM declarations dec
              WHERE dec.declarant_id = d.id AND COALESCE(dec.is_void, 0) = 0
              ORDER BY dec.date_submitted DESC, dec.created_at DESC
              LIMIT 1) as last_submitted_date,
            ${dueExpr} as next_due_date,
            d.status
          FROM declarants d
          JOIN organizations o ON o.id = d.organization_id
          WHERE d.deleted_at IS NULL AND o.deleted_at IS NULL
            AND ${dueExpr} IS NOT NULL AND ${dueExpr} != ''
            AND ${dueExpr} <= date('now', '+90 days')
            AND COALESCE((SELECT dec.declaration_type
                            FROM declarations dec
                           WHERE dec.declarant_id = d.id AND COALESCE(dec.is_void, 0) = 0
                           ORDER BY dec.date_submitted DESC, dec.created_at DESC
                           LIMIT 1), '') != 'exit'
        `;
        params = [];
        if (orgFilter.value) {
          sql += ` AND d.organization_id = ?`;
          params.push(orgFilter.value);
        }
        if (categoryFilter.value) {
          sql += ` AND o.category = ?`;
          params.push(categoryFilter.value);
        }
        if (lgaFilter.value) {
          sql += ` AND o.lga = ?`;
          params.push(lgaFilter.value);
        }
        sql += ` ORDER BY next_due_date ASC, o.name, d.full_name`;

        const dueRows = await db.select(sql, params);
        const todayDue = new Date();
        todayDue.setHours(0, 0, 0, 0);
        reportData.value = dueRows.map(d => {
          const dt = new Date(d.next_due_date + 'T00:00:00');
          const diff = Math.round((todayDue - dt) / 86400000);
          return {
            ...d,
            days_overdue: Math.max(0, diff),
            is_overdue: diff >= 0,
          };
        });
        const ov = reportData.value.filter(d => d.is_overdue).length;
        const up = reportData.value.length - ov;
        chart = {
          labels: ['Overdue', 'Upcoming (90d)'],
          datasets: [{
            label: 'Count',
            data: [ov, up],
            backgroundColor: ['#ef4444', '#f59e0b'],
          }]
        };
        break;
      }

      case 'asset_verification': {
        sql = `
          SELECT
            d.*,
            (SELECT COALESCE(dec.reference_no, dec.slip_number)
               FROM declarations dec
              WHERE dec.declarant_id = d.id AND COALESCE(dec.is_void, 0) = 0
              ORDER BY dec.date_submitted DESC, dec.created_at DESC
              LIMIT 1) as latest_reference_no,
            o.name as organization_name,
            o.category as organization_category,
            o.lga as organization_lga
          FROM declarants d
          JOIN organizations o ON o.id = d.organization_id
          WHERE d.deleted_at IS NULL AND o.deleted_at IS NULL
            AND d.status IN ('submitted', 'verified')
            AND (
              (d.next_verification_due IS NOT NULL AND d.next_verification_due != '' AND d.next_verification_due <= date('now'))
              OR (
                (d.next_verification_due IS NULL OR d.next_verification_due = '')
                AND d.last_verification_date IS NOT NULL
                AND d.last_verification_date != ''
                AND date(d.last_verification_date, '+4 years') <= date('now')
              )
              OR (
                (d.next_verification_due IS NULL OR d.next_verification_due = '')
                AND (d.last_verification_date IS NULL OR d.last_verification_date = '')
                AND EXISTS (
                  SELECT 1 FROM declarations dec_v
                  WHERE dec_v.declarant_id = d.id
                    AND COALESCE(dec_v.is_void, 0) = 0
                    AND date(dec_v.date_submitted, '+4 years') <= date('now')
                )
                AND NOT EXISTS (
                  SELECT 1 FROM declarations dec_r
                  WHERE dec_r.declarant_id = d.id
                    AND COALESCE(dec_r.is_void, 0) = 0
                    AND date(dec_r.date_submitted, '+4 years') > date('now')
                )
              )
            )
        `;
        params = [];
        if (orgFilter.value) {
          sql += ` AND d.organization_id = ?`;
          params.push(orgFilter.value);
        }
        if (categoryFilter.value) {
          sql += ` AND o.category = ?`;
          params.push(categoryFilter.value);
        }
        if (lgaFilter.value) {
          sql += ` AND o.lga = ?`;
          params.push(lgaFilter.value);
        }
        sql += ` ORDER BY 
          CASE WHEN d.next_verification_due IS NULL THEN 0 ELSE 1 END,
          d.next_verification_due ASC NULLS FIRST`;
        
        const verRows = await db.select(sql, params);
        const today2 = new Date();
        today2.setHours(0, 0, 0, 0);
        
        reportData.value = verRows.map(d => {
          let daysOverdue = 0;
          let isOverdue = false;
          
          if (d.next_verification_due) {
            const dueDate = new Date(d.next_verification_due + 'T00:00:00');
            daysOverdue = Math.floor((today2 - dueDate) / (1000 * 60 * 60 * 24));
            isOverdue = daysOverdue > 0;
          } else if (d.last_verification_date) {
            const lastVerified = new Date(d.last_verification_date + 'T00:00:00');
            const nextDue = new Date(lastVerified);
            nextDue.setFullYear(lastVerified.getFullYear() + 4);
            daysOverdue = Math.floor((today2 - nextDue) / (1000 * 60 * 60 * 24));
            isOverdue = daysOverdue > 0;
          } else {
            const cycleStart = new Date(`${d.declaration_cycle_year}-01-01`);
            const nextDue = new Date(cycleStart);
            nextDue.setFullYear(cycleStart.getFullYear() + 4);
            daysOverdue = Math.floor((today2 - nextDue) / (1000 * 60 * 60 * 24));
            isOverdue = daysOverdue > 0;
          }

          return {
            ...d,
            days_overdue: Math.max(0, daysOverdue),
            is_overdue: isOverdue,
          };
        });
        
        // Chart: overdue vs not
        const overdueCount = reportData.value.filter(d => d.is_overdue).length;
        const notOverdueCount = reportData.value.length - overdueCount;
        chart = {
          labels: ['Overdue', 'Not Overdue'],
          datasets: [{
            label: 'Count',
            data: [overdueCount, notOverdueCount],
            backgroundColor: ['#ef4444', '#22c55e'],
          }]
        };
        break;
      }

      case 'visits': {
        sql = `
          SELECT
            v.*,
            o.name as organization_name
          FROM visits v
          JOIN organizations o ON o.id = v.organization_id
          WHERE o.deleted_at IS NULL
            AND v.visit_date >= ? AND v.visit_date <= ?
        `;
        params = [dateFrom.value, dateTo.value];
        if (orgFilter.value) {
          sql += ` AND v.organization_id = ?`;
          params.push(orgFilter.value);
        }
        if (categoryFilter.value) {
          sql += ` AND o.category = ?`;
          params.push(categoryFilter.value);
        }
        if (lgaFilter.value) {
          sql += ` AND o.lga = ?`;
          params.push(lgaFilter.value);
        }
        sql += ` ORDER BY v.visit_date DESC`;
        
        const vRows2 = await db.select(sql, params);
        reportData.value = vRows2.map(v => ({
          ...v,
          team_members: v.team_members ? JSON.parse(v.team_members) : [],
        }));
        
        // Chart by status
        const statusCounts = {};
        reportData.value.forEach(r => {
          const label = formatStatusLabel(r.status);
          statusCounts[label] = (statusCounts[label] || 0) + 1;
        });
        chart = {
          labels: Object.keys(statusCounts),
          datasets: [{
            label: 'Count',
            data: Object.values(statusCounts),
            backgroundColor: ['#3b82f6', '#f59e0b', '#22c55e', '#ef4444'],
          }]
        };
        break;
      }

      case 'activities': {
        sql = `
          SELECT
            a.*,
            o.name as organization_name
          FROM activities a
          LEFT JOIN organizations o ON o.id = a.organization_id
          WHERE a.date >= ? AND a.date <= ?
        `;
        params = [dateFrom.value, dateTo.value];
        if (orgFilter.value) {
          sql += ` AND a.organization_id = ?`;
          params.push(orgFilter.value);
        }
        if (categoryFilter.value) {
          sql += ` AND o.category = ?`;
          params.push(categoryFilter.value);
        }
        if (lgaFilter.value) {
          sql += ` AND o.lga = ?`;
          params.push(lgaFilter.value);
        }
        sql += ` ORDER BY a.date DESC`;
        
        const aRows = await db.select(sql, params);
        reportData.value = aRows;
        
        // Chart by type
        const actTypeCounts = {};
        reportData.value.forEach(r => {
          const label = formatTypeLabel(r.type);
          actTypeCounts[label] = (actTypeCounts[label] || 0) + 1;
        });
        chart = {
          labels: Object.keys(actTypeCounts),
          datasets: [{
            label: 'Count',
            data: Object.values(actTypeCounts),
            backgroundColor: ['#3b82f6', '#8b5cf6', '#ec4899', '#ef4444', '#f59e0b', '#22c55e', '#06b6d4'],
          }]
        };
        break;
      }

      case 'summary':
        // Executive summary - multiple queries
        const [
          mdaCount,
          declarantCount,
          submittedCount,
          notSubmittedCount,
          declarationDueCount,
          upcomingVisitsCount,
          completedVisitsCount,
          activitiesCount,
        ] = await Promise.all([
          db.selectOne(`SELECT COUNT(*) as count FROM organizations WHERE deleted_at IS NULL`),
          db.selectOne(`SELECT COUNT(*) as count FROM declarants WHERE deleted_at IS NULL`),
          db.selectOne(`SELECT COUNT(*) as count FROM declarations WHERE date_submitted >= ? AND date_submitted <= ? AND COALESCE(is_void, 0) = 0`, [dateFrom.value, dateTo.value]),
          db.selectOne(`SELECT COUNT(*) as count FROM declarants d JOIN organizations o ON o.id = d.organization_id WHERE d.deleted_at IS NULL AND o.deleted_at IS NULL AND d.date_due_for_declaration IS NOT NULL AND d.date_due_for_declaration != '' AND d.date_due_for_declaration <= date('now') AND (d.status = 'not_submitted' OR NOT EXISTS (SELECT 1 FROM declarations dec2 WHERE dec2.declarant_id = d.id AND COALESCE(dec2.is_void, 0) = 0 AND dec2.next_due_date IS NOT NULL AND dec2.next_due_date > date('now')))`),
          db.selectOne(`SELECT COUNT(*) as count FROM declarants d JOIN organizations o ON o.id = d.organization_id WHERE d.deleted_at IS NULL AND o.deleted_at IS NULL AND COALESCE((SELECT dec.next_due_date FROM declarations dec WHERE dec.declarant_id = d.id AND COALESCE(dec.is_void, 0) = 0 ORDER BY dec.date_submitted DESC, dec.created_at DESC LIMIT 1), d.date_due_for_declaration) IS NOT NULL AND COALESCE((SELECT dec.next_due_date FROM declarations dec WHERE dec.declarant_id = d.id AND COALESCE(dec.is_void, 0) = 0 ORDER BY dec.date_submitted DESC, dec.created_at DESC LIMIT 1), d.date_due_for_declaration) != '' AND COALESCE((SELECT dec.next_due_date FROM declarations dec WHERE dec.declarant_id = d.id AND COALESCE(dec.is_void, 0) = 0 ORDER BY dec.date_submitted DESC, dec.created_at DESC LIMIT 1), d.date_due_for_declaration) <= date('now', '+90 days') AND COALESCE((SELECT dec.declaration_type FROM declarations dec WHERE dec.declarant_id = d.id AND COALESCE(dec.is_void, 0) = 0 ORDER BY dec.date_submitted DESC, dec.created_at DESC LIMIT 1), '') != 'exit'`),
          db.selectOne(`SELECT COUNT(*) as count FROM visits WHERE visit_date >= date('now') AND status IN ('planned', 'in_progress')`),
          db.selectOne(`SELECT COUNT(*) as count FROM visits WHERE status = 'completed'`),
          db.selectOne(`SELECT COUNT(*) as count FROM activities WHERE date >= ? AND date <= ?`, [dateFrom.value, dateTo.value]),
        ]);

        // Top 5 MDAs by compliance
        const topCompliance = await db.select(`
          SELECT o.name,
            COUNT(d.id) as total_declarants,
            SUM(CASE WHEN d.status IN ('submitted', 'verified') THEN 1 ELSE 0 END) as submitted_count,
            CASE WHEN COUNT(d.id) > 0
              THEN ROUND(SUM(CASE WHEN d.status IN ('submitted', 'verified') THEN 1 ELSE 0 END) * 100.0 / COUNT(d.id), 1)
              ELSE 0 END as compliance_rate
          FROM organizations o
          LEFT JOIN declarants d ON d.organization_id = o.id AND d.deleted_at IS NULL
          WHERE o.deleted_at IS NULL
          GROUP BY o.id, o.name
          HAVING total_declarants > 0
          ORDER BY compliance_rate ASC
          LIMIT 5
        `);

        // Bottom 5 MDAs by compliance
        const bottomCompliance = await db.select(`
          SELECT o.name,
            COUNT(d.id) as total_declarants,
            SUM(CASE WHEN d.status IN ('submitted', 'verified') THEN 1 ELSE 0 END) as submitted_count,
            CASE WHEN COUNT(d.id) > 0
              THEN ROUND(SUM(CASE WHEN d.status IN ('submitted', 'verified') THEN 1 ELSE 0 END) * 100.0 / COUNT(d.id), 1)
              ELSE 0 END as compliance_rate
          FROM organizations o
          LEFT JOIN declarants d ON d.organization_id = o.id AND d.deleted_at IS NULL
          WHERE o.deleted_at IS NULL
          GROUP BY o.id, o.name
          HAVING total_declarants > 0
          ORDER BY compliance_rate DESC
          LIMIT 5
        `);

        reportData.value = {
          stats: {
            totalMDAs: mdaCount?.count || 0,
            totalDeclarants: declarantCount?.count || 0,
            submittedThisPeriod: submittedCount?.count || 0,
            notSubmitted: notSubmittedCount?.count || 0,
            declarationDue: declarationDueCount?.count || 0,
            upcomingVisits: upcomingVisitsCount?.count || 0,
            completedVisits: completedVisitsCount?.count || 0,
            activitiesThisPeriod: activitiesCount?.count || 0,
          },
          topCompliance,
          bottomCompliance,
        };

        chart = {
          labels: ['Submitted', 'Not Submitted', 'Declaration Due'],
          datasets: [{
            label: 'Count',
            data: [
              submittedCount?.count || 0,
              notSubmittedCount?.count || 0,
              declarationDueCount?.count || 0,
            ],
            backgroundColor: ['#22c55e', '#ef4444', '#3b82f6'],
          }]
        };
        break;
    }

    chartData.value = chart;
  } catch (error) {
    console.error('Failed to generate report:', error);
    toast.error('Failed to generate report: ' + String(error?.message || error));
  } finally {
    isLoading.value = false;
  }
}

async function exportReport() {
  if (activeReport.value === 'summary') {
    toast.info('Executive Summary export is not tabular — use Print Report instead');
    return;
  }
  
  if (!reportData.value || reportData.value.length === 0) {
    toast.warning('No data to export');
    return;
  }

  const data = reportData.value.map(r => {
    const row = { ...r };
    // Remove complex fields
    delete row.team_members;
    return row;
  });

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(data);
  XLSX.utils.book_append_sheet(wb, ws, 'Report');
  await saveWorkbook(wb, `${activeReport.value}_Report_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

async function printReport() {
  const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
  const officeName = settingsStore.officeName || 'Code of Conduct Bureau, State Office';
  const reportInfo = reportTypes.find(r => r.id === activeReport.value);
  const dateRange = dateFrom.value && dateTo.value 
    ? `${new Date(dateFrom.value).toLocaleDateString('en-GB')} - ${new Date(dateTo.value).toLocaleDateString('en-GB')}`
    : 'All Dates';

  let html = `
    <div class="print-header">
      <h1>CODE OF CONDUCT BUREAU</h1>
      <p>${officeName}</p>
      <p><strong>${reportInfo.label}</strong> — ${today}</p>
    </div>
    <div class="print-meta">
      <span><strong>Date Range:</strong> ${dateRange}</span>
      <span><strong>Organization:</strong> ${orgFilter.value ? organizations.value.find(o => o.id === orgFilter.value)?.name || 'Filtered' : 'All'}</span>
      <span><strong>Category:</strong> ${categoryFilter.value || 'All'}</span>
      <span><strong>LGA:</strong> ${lgaFilter.value || 'All'}</span>
    </div>
  `;

  if (activeReport.value === 'summary') {
    const stats = reportData.value?.stats || {};
    html += `
      <div class="summary-grid">
        <div class="summary-card"><h4>Total MDAs</h4><div class="value">${stats.totalMDAs}</div></div>
        <div class="summary-card"><h4>Total Declarants</h4><div class="value">${stats.totalDeclarants}</div></div>
        <div class="summary-card"><h4>Submitted This Period</h4><div class="value">${stats.submittedThisPeriod}</div></div>
        <div class="summary-card"><h4>Not Submitted / Defaulters</h4><div class="value" style="color:#ef4444">${stats.notSubmitted}</div></div>
        <div class="summary-card"><h4>Declaration Due</h4><div class="value" style="color:#3b82f6">${stats.declarationDue}</div></div>
        <div class="summary-card"><h4>Upcoming Visits</h4><div class="value" style="color:#f59e0b">${stats.upcomingVisits}</div></div>
        <div class="summary-card"><h4>Completed Visits</h4><div class="value" style="color:#22c55e">${stats.completedVisits}</div></div>
        <div class="summary-card"><h4>Activities</h4><div class="value">${stats.activitiesThisPeriod}</div></div>
      </div>
    `;

    if (reportData.value?.topCompliance?.length) {
      html += `<h3>Lowest Compliance MDAs (Bottom 5)</h3><table><thead><tr><th>MDA</th><th>Total</th><th>Submitted</th><th>Rate</th></tr></thead><tbody>`;
      reportData.value.topCompliance.forEach(m => {
        html += `<tr><td>${m.name}</td><td>${m.total_declarants}</td><td>${m.submitted_count}</td><td>${m.compliance_rate}%</td></tr>`;
      });
      html += `</tbody></table>`;
    }

    if (reportData.value?.bottomCompliance?.length) {
      html += `<h3>Highest Compliance MDAs (Top 5)</h3><table><thead><tr><th>MDA</th><th>Total</th><th>Submitted</th><th>Rate</th></tr></thead><tbody>`;
      reportData.value.bottomCompliance.forEach(m => {
        html += `<tr><td>${m.name}</td><td>${m.total_declarants}</td><td>${m.submitted_count}</td><td>${m.compliance_rate}%</td></tr>`;
      });
      html += `</tbody></table>`;
    }
  } else {
    const columns = getPrintColumns();
    html += `<table><thead><tr>`;
    columns.forEach(c => html += `<th>${c.label}</th>`);
    html += `</tr></thead><tbody>`;
    
    reportData.value.forEach((r) => {
      html += `<tr>`;
      columns.forEach(c => {
        let val = r[c.key];
        if (c.key === 'status' || c.key === 'verification_status') {
          val = formatStatusLabel(val);
        } else if (c.key === 'declaration_type' || c.key === 'purpose' || c.key === 'type') {
          val = formatTypeLabel(val);
        } else if (c.key === 'date_submitted' || c.key === 'visit_date' || c.key === 'date' || c.key === 'next_due_date' || c.key === 'next_verification_due' || c.key === 'last_verification_date' || c.key === 'date_due_for_declaration') {
          val = val ? formatDate(val) : '—';
        } else if (c.key === 'team_members') {
          val = r.team_members ? r.team_members.join(', ') : '—';
        } else if (c.key === 'compliance_rate') {
          val = `${val ?? 0}%`;
        }
        html += `<td>${val ?? '—'}</td>`;
      });
      html += `</tr>`;
    });
    html += `</tbody></table>`;
  }

  html += `
    <div class="print-footer">
      <span>${officeName}</span>
      <span>Generated: ${today} by ${authStore.user?.full_name || 'System'}</span>
    </div>
  `;

  await printHtml({ html, orientation: 'landscape' });
}

function getPrintColumns() {
  switch (activeReport.value) {
    case 'compliance':
      return [
        { key: 'name', label: 'MDA' },
        { key: 'category', label: 'Category' },
        { key: 'lga', label: 'LGA' },
        { key: 'total_declarants', label: 'Total' },
        { key: 'submitted_count', label: 'Submitted' },
        { key: 'verified_count', label: 'Verified' },
        { key: 'not_submitted_count', label: 'Not Submitted' },
        { key: 'compliance_rate', label: 'Rate %' },
      ];
    case 'declarations':
      return [
        { key: 'reference_no', label: 'Reference No' },
        { key: 'declaration_type', label: 'Type' },
        { key: 'date_submitted', label: 'Date Submitted' },
        { key: 'declarant_name', label: 'Declarant' },
        { key: 'staff_id', label: 'Staff ID' },
        { key: 'organization_name', label: 'Organization' },
        { key: 'category', label: 'Category' },
        { key: 'verification_status', label: 'Verification' },
        { key: 'next_due_date', label: 'Next Due' },
      ];
    case 'defaulters':
      return [
        { key: 'full_name', label: 'Full Name' },
        { key: 'staff_id', label: 'Staff ID' },
        { key: 'rank', label: 'Rank' },
        { key: 'grade_level', label: 'GL' },
        { key: 'organization_name', label: 'Organization' },
        { key: 'category', label: 'Category' },
        { key: 'date_due_for_declaration', label: 'Due Date' },
        { key: 'days_overdue', label: 'Days Overdue' },
        { key: 'last_declaration_date', label: 'Last Declaration' },
      ];
    case 'declaration_due':
      return [
        { key: 'latest_reference_no', label: 'Reference No.' },
        { key: 'full_name', label: 'Full Name' },
        { key: 'rank', label: 'Rank' },
        { key: 'organization_name', label: 'Organization' },
        { key: 'category', label: 'Category' },
        { key: 'last_submitted_date', label: 'Last Submitted' },
        { key: 'next_due_date', label: 'Next Due Date' },
        { key: 'days_overdue', label: 'Days Overdue' },
        { key: 'status', label: 'Status' },
      ];
    case 'asset_verification':
      return [
        { key: 'latest_reference_no', label: 'Reference No.' },
        { key: 'full_name', label: 'Full Name' },
        { key: 'staff_id', label: 'Staff ID' },
        { key: 'organization_name', label: 'Organization' },
        { key: 'category', label: 'Category' },
        { key: 'next_verification_due', label: 'Next Verification' },
        { key: 'last_verification_date', label: 'Last Verified' },
        { key: 'verification_count', label: 'Count' },
        { key: 'days_overdue', label: 'Days Overdue' },
        { key: 'status', label: 'Status' },
      ];
    case 'visits':
      return [
        { key: 'visit_date', label: 'Date' },
        { key: 'organization_name', label: 'Organization' },
        { key: 'purpose', label: 'Purpose' },
        { key: 'status', label: 'Status' },
        { key: 'team_members', label: 'Team' },
        { key: 'verified_count', label: 'Verified' },
        { key: 'defaulted_count', label: 'Defaulted' },
        { key: 'outcome', label: 'Outcome' },
      ];
    case 'activities':
      return [
        { key: 'date', label: 'Date' },
        { key: 'title', label: 'Title' },
        { key: 'type', label: 'Type' },
        { key: 'location', label: 'Location' },
        { key: 'organization_name', label: 'Organization' },
        { key: 'status', label: 'Status' },
        { key: 'attendees_count', label: 'Attendees' },
        { key: 'outcome', label: 'Outcome' },
      ];
    default:
      return [];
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

function getStatusClass(status) {
  switch (status) {
    case 'planned': return 'bg-blue-100 text-blue-800';
    case 'in_progress': return 'bg-amber-100 text-amber-800';
    case 'completed': return 'bg-green-100 text-green-800';
    case 'cancelled': return 'bg-red-100 text-red-800';
    case 'submitted': return 'bg-status-submitted-bg text-status-submitted-text';
    case 'verified': return 'bg-status-verified-bg text-status-verified-text';
    case 'not_submitted': return 'bg-status-not_submitted-bg text-status-not_submitted-text';
    case 'overdue': return 'bg-status-overdue-bg text-status-overdue-text';
    case 'queried': return 'bg-status-queried-bg text-status-queried-text';
    case 'cleared': return 'bg-status-cleared-bg text-status-cleared-text';
    default: return 'bg-gray-100 text-gray-600';
  }
}

function getVerificationStatusClass(status) {
  switch (status) {
    case 'verified': return 'bg-status-verified-bg text-status-verified-text';
    case 'queried': return 'bg-status-queried-bg text-status-queried-text';
    default: return 'bg-status-overdue-bg text-status-overdue-text';
  }
}

function getTableColumns() {
  return getPrintColumns();
}

function formatValue(val, key) {
  if (val === null || val === undefined || val === '') return '—';
  if (['date_submitted', 'visit_date', 'date', 'next_due_date', 'next_verification_due', 'last_verification_date', 'date_due_for_declaration', 'last_declaration_date'].includes(key)) {
    return formatDate(val);
  }
  if (key === 'team_members') {
    return Array.isArray(val) ? val.join(', ') : String(val);
  }
  if (key === 'compliance_rate') {
    return `${val}%`;
  }
  if (key === 'status' || key === 'verification_status') {
    return formatStatusLabel(val);
  }
  if (key === 'declaration_type' || key === 'purpose' || key === 'type') {
    return formatTypeLabel(val);
  }
  return val;
}

const cssBarItems = computed(() => {
  if (!chartData.value || !chartData.value.labels?.length) return [];
  const ds = chartData.value.datasets?.[0];
  if (!ds || !ds.data?.length) return [];
  const maxVal = activeReport.value === 'compliance'
    ? 100
    : Math.max(...ds.data.map(v => Number(v) || 0), 1);
  return chartData.value.labels.map((label, i) => {
    const value = Number(ds.data[i]) || 0;
    const color = Array.isArray(ds.backgroundColor)
      ? ds.backgroundColor[i % ds.backgroundColor.length]
      : (ds.backgroundColor || '#14532D');
    return {
      label,
      value,
      pct: Math.min(100, Math.round((value / maxVal) * 100)),
      suffix: activeReport.value === 'compliance' ? '%' : '',
      color,
    };
  });
});

onMounted(async () => {
  await loadFilters();
  await generateReport();
});
</script>

<template>
  <div class="p-6 space-y-6">
    <!-- Header -->
    <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold text-text-primary">Reports</h1>
        <p class="text-text-secondary mt-1">Generate and export compliance and operational reports</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button @click="exportReport" class="btn-secondary flex items-center gap-2" :disabled="activeReport === 'summary' || !reportData.length">
          <Download class="w-4 h-4" />
          Export to Excel
        </button>
        <button @click="printReport" class="btn-secondary flex items-center gap-2">
          <Printer class="w-4 h-4" />
          Print Report
        </button>
      </div>
    </div>

    <!-- Report Type Selector -->
    <div class="card p-4">
      <div class="flex flex-wrap gap-2">
        <button
          v-for="r in reportTypes"
          :key="r.id"
          @click="activeReport = r.id; generateReport()"
          :class="[
            'px-4 py-2 rounded-lg text-sm font-medium transition-all flex items-center gap-2',
            activeReport === r.id
              ? 'bg-primary text-white shadow-md'
              : 'text-text-secondary hover:text-text-primary hover:bg-gray-100'
          ]"
        >
          <component :is="r.icon" class="w-4 h-4" />
          {{ r.label }}
        </button>
      </div>
      <p class="text-xs text-text-secondary mt-2">{{ reportTypes.find(r => r.id === activeReport)?.desc }}</p>
    </div>

    <!-- Filters -->
    <div class="card p-4">
      <div class="flex flex-col sm:flex-row gap-4">
        <div v-if="activeReport !== 'summary'" class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <input v-model="dateFrom" @change="generateReport" type="date" class="input-field" placeholder="From Date" />
          <input v-model="dateTo" @change="generateReport" type="date" class="input-field" placeholder="To Date" />
        </div>
        <select v-model="orgFilter" @change="generateReport" class="input-field w-56">
          <option value="">All Organizations</option>
          <option v-for="o in organizations" :key="o.id" :value="o.id">{{ o.name }}</option>
        </select>
        <select v-model="categoryFilter" @change="generateReport" class="input-field w-36">
          <option value="">All Categories</option>
          <option value="LGPO">LGPO</option>
          <option value="SPO">SPO</option>
          <option value="FPO">FPO</option>
        </select>
        <select v-model="lgaFilter" @change="generateReport" class="input-field w-40">
          <option value="">All LGAs</option>
          <option v-for="lga in availableLgas" :key="lga" :value="lga">{{ lga }}</option>
        </select>
        <button @click="generateReport" class="btn-primary flex items-center gap-2">
          <Search class="w-4 h-4" />
          Generate
        </button>
      </div>
    </div>

    <!-- Chart (CSS horizontal bars, 100% offline) -->
    <div v-if="cssBarItems.length > 0 && activeReport !== 'summary'" class="card p-4">
      <h3 class="text-lg font-semibold text-text-primary mb-4">{{ reportTypes.find(r => r.id === activeReport)?.label }} - Chart</h3>
      <div class="space-y-2.5">
        <div v-for="(bar, idx) in cssBarItems" :key="idx" class="flex items-center gap-3 text-sm">
          <div class="w-44 truncate text-text-primary font-medium" :title="bar.label">{{ bar.label }}</div>
          <div class="flex-1 h-5 bg-gray-100 rounded overflow-hidden">
            <div
              class="h-full rounded transition-all duration-300"
              :style="{ width: bar.pct + '%', backgroundColor: bar.color }"
            />
          </div>
          <div class="w-16 text-right font-semibold text-text-primary">{{ bar.value }}{{ bar.suffix }}</div>
        </div>
      </div>
    </div>

    <!-- Report Content -->
    <div class="card">
      <div v-if="isLoading" class="p-8 text-center">
        <div class="inline-block animate-spin rounded-full h-8 w-8 border-4 border-primary border-t-transparent"></div>
        <p class="mt-2 text-text-secondary">Generating report...</p>
      </div>

      <div v-else-if="activeReport === 'summary'" class="p-6">
        <div v-if="reportData.stats" class="space-y-6">
          <!-- Stats Grid -->
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div class="card p-4">
              <p class="text-sm font-medium text-text-secondary">Total MDAs</p>
              <p class="text-3xl font-bold text-text-primary mt-1">{{ reportData.stats.totalMDAs }}</p>
            </div>
            <div class="card p-4">
              <p class="text-sm font-medium text-text-secondary">Total Declarants</p>
              <p class="text-3xl font-bold text-text-primary mt-1">{{ reportData.stats.totalDeclarants }}</p>
            </div>
            <div class="card p-4">
              <p class="text-sm font-medium text-text-secondary">Submitted This Period</p>
              <p class="text-3xl font-bold text-emerald-600 mt-1">{{ reportData.stats.submittedThisPeriod }}</p>
            </div>
            <div class="card p-4">
              <p class="text-sm font-medium text-text-secondary">Not Submitted</p>
              <p class="text-3xl font-bold text-red-600 mt-1">{{ reportData.stats.notSubmitted }}</p>
            </div>
            <div class="card p-4">
              <p class="text-sm font-medium text-text-secondary">Declaration Due</p>
              <p class="text-3xl font-bold text-blue-600 mt-1">{{ reportData.stats.declarationDue }}</p>
            </div>
            <div class="card p-4">
              <p class="text-sm font-medium text-text-secondary">Upcoming Visits</p>
              <p class="text-3xl font-bold text-amber-600 mt-1">{{ reportData.stats.upcomingVisits }}</p>
            </div>
            <div class="card p-4">
              <p class="text-sm font-medium text-text-secondary">Completed Visits</p>
              <p class="text-3xl font-bold text-green-600 mt-1">{{ reportData.stats.completedVisits }}</p>
            </div>
            <div class="card p-4">
              <p class="text-sm font-medium text-text-secondary">Activities</p>
              <p class="text-3xl font-bold text-purple-600 mt-1">{{ reportData.stats.activitiesThisPeriod }}</p>
            </div>
          </div>

          <!-- Compliance Tables -->
          <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div v-if="reportData.topCompliance?.length">
              <h3 class="text-lg font-semibold text-text-primary mb-3">Lowest Compliance MDAs</h3>
              <div class="overflow-x-auto">
                <table class="table">
                  <thead>
                    <tr>
                      <th>MDA</th>
                      <th>Total</th>
                      <th>Submitted</th>
                      <th>Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="m in reportData.topCompliance" :key="m.name">
                      <td>{{ m.name }}</td>
                      <td>{{ m.total_declarants }}</td>
                      <td>{{ m.submitted_count }}</td>
                      <td class="text-red-600 font-bold">{{ m.compliance_rate }}%</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
            <div v-if="reportData.bottomCompliance?.length">
              <h3 class="text-lg font-semibold text-text-primary mb-3">Highest Compliance MDAs</h3>
              <div class="overflow-x-auto">
                <table class="table">
                  <thead>
                    <tr>
                      <th>MDA</th>
                      <th>Total</th>
                      <th>Submitted</th>
                      <th>Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="m in reportData.bottomCompliance" :key="m.name">
                      <td>{{ m.name }}</td>
                      <td>{{ m.total_declarants }}</td>
                      <td>{{ m.submitted_count }}</td>
                      <td class="text-green-600 font-bold">{{ m.compliance_rate }}%</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div v-else class="overflow-x-auto">
        <table v-if="reportData.length > 0" class="table">
          <thead>
            <tr>
              <th v-for="col in getTableColumns()" :key="col.key">{{ col.label }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, index) in reportData" :key="row.id || index">
              <td v-for="col in getTableColumns()" :key="col.key">
                <template v-if="col.render">
                  <component :is="col.render" :row="row" :index="index" />
                </template>
                <template v-else>
                  {{ formatValue(row[col.key], col.key) }}
                </template>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else class="p-8 text-center text-text-secondary">
          <BarChart2 class="w-12 h-12 mx-auto text-gray-300 mb-2" />
          <p>No data found for selected filters</p>
        </div>
      </div>
    </div>
  </div>
</template>