import { ref, nextTick } from 'vue';

export const printState = ref({
  active: false,
  html: '',
  orientation: 'landscape',
});

let cleanupTimer = null;

function setDynamicPageStyle(orientation, margin = '12mm') {
  let styleEl = document.getElementById('ccb-print-page-style');
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'ccb-print-page-style';
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = `@page { size: A4 ${orientation}; margin: ${margin}; }`;
}

function clearDynamicPageStyle() {
  const styleEl = document.getElementById('ccb-print-page-style');
  if (styleEl) styleEl.remove();
}

function cleanupPrintHost() {
  if (cleanupTimer) {
    clearTimeout(cleanupTimer);
    cleanupTimer = null;
  }
  document.body.classList.remove('ccb-printing-host');
  document.body.classList.remove('ccb-printing-slip');
  printState.value = { active: false, html: '', orientation: 'landscape' };
  clearDynamicPageStyle();
}

/**
 * In-window printing for lists and reports (no popups).
 * Renders report HTML into #ccb-print-host, hides app shell & toasts via @media print,
 * triggers window.print(), and cleans up on afterprint.
 */
export async function printHtml({ html, orientation = 'landscape', margin = '12mm' }) {
  cleanupPrintHost();
  setDynamicPageStyle(orientation, margin);
  printState.value = {
    active: true,
    html,
    orientation,
  };
  document.body.classList.add('ccb-printing-host');

  await nextTick();
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

  const onAfterPrint = () => {
    window.removeEventListener('afterprint', onAfterPrint);
    cleanupPrintHost();
  };
  window.addEventListener('afterprint', onAfterPrint, { once: true });
  cleanupTimer = setTimeout(() => {
    window.removeEventListener('afterprint', onAfterPrint);
    cleanupPrintHost();
  }, 60000);

  window.print();
}

/**
 * In-window A4 portrait printing for the official FORM CCB 1 Acknowledgement Slip.
 * Uses @page { size: A4 portrait; margin: 0; } so the 210mm x 297mm slip container fits on exactly 1 page.
 */
export function printSlip(onDone) {
  document.body.classList.remove('ccb-printing-host');
  setDynamicPageStyle('portrait', '0');
  document.body.classList.add('ccb-printing-slip');

  const onAfterPrint = () => {
    window.removeEventListener('afterprint', onAfterPrint);
    document.body.classList.remove('ccb-printing-slip');
    clearDynamicPageStyle();
    if (typeof onDone === 'function') onDone();
  };
  window.addEventListener('afterprint', onAfterPrint, { once: true });

  window.print();
}
