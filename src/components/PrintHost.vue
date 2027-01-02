<script setup>
import { printState } from '@/services/print';
</script>

<template>
  <div
    v-if="printState.active"
    id="ccb-print-host"
    class="ccb-print-host"
    v-html="printState.html"
  />
</template>

<style>
.ccb-print-host {
  display: none;
}

@media print {
  body.ccb-printing-host .app-shell {
    display: none !important;
  }

  body.ccb-printing-host .ccb-print-host {
    display: block !important;
    background: #ffffff !important;
    color: #111827 !important;
    font-family: Arial, Helvetica, sans-serif;
    font-size: 10pt;
    line-height: 1.35;
    width: 100%;
  }

  .ccb-print-host .print-header {
    text-align: center;
    margin-bottom: 14px;
    border-bottom: 2px solid #14532d;
    padding-bottom: 8px;
  }

  .ccb-print-host .print-header h1 {
    margin: 0;
    font-size: 16pt;
    color: #14532d;
    letter-spacing: 0.04em;
  }

  .ccb-print-host .print-header p {
    margin: 2px 0;
    font-size: 9.5pt;
    color: #4b5563;
  }

  .ccb-print-host .print-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
    margin-bottom: 12px;
    font-size: 9pt;
    color: #374151;
  }

  .ccb-print-host table {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 16px;
    page-break-inside: auto;
  }

  .ccb-print-host thead {
    display: table-header-group;
  }

  .ccb-print-host tfoot {
    display: table-footer-group;
  }

  .ccb-print-host tr {
    page-break-inside: avoid;
    break-inside: avoid;
  }

  .ccb-print-host th,
  .ccb-print-host td {
    border: 1px solid #d1d5db;
    padding: 4px 6px;
    text-align: left;
    font-size: 8.5pt;
    vertical-align: top;
  }

  .ccb-print-host th {
    background: #14532d !important;
    color: #ffffff !important;
    font-weight: 700;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  .ccb-print-host tr:nth-child(even) td {
    background: #f9fafb !important;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  .ccb-print-host .mda-header td {
    background: #e8f5e9 !important;
    font-weight: 700;
    color: #14532d;
    padding: 6px;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  .ccb-print-host .summary-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 8px;
    margin-bottom: 14px;
  }

  .ccb-print-host .summary-card {
    border: 1px solid #d1d5db;
    padding: 8px;
    border-radius: 4px;
  }

  .ccb-print-host .summary-card h4 {
    margin: 0 0 4px 0;
    font-size: 8.5pt;
    color: #4b5563;
  }

  .ccb-print-host .summary-card .value {
    font-size: 15pt;
    font-weight: 700;
    color: #14532d;
  }

  .ccb-print-host .print-footer {
    margin-top: 16px;
    padding-top: 8px;
    border-top: 1px solid #d1d5db;
    display: flex;
    justify-content: space-between;
    font-size: 8.5pt;
    color: #6b7280;
  }
}
</style>
