<script setup>
import { ref, onMounted, onUnmounted, computed, watch, nextTick } from 'vue';
import { Printer, X, Info } from 'lucide-vue-next';
import { formatReceivedDate, numberToWords } from '@/services/slip';
import { printSlip } from '@/services/print';

const props = defineProps(['modelValue', 'slipData']);
const emit = defineEmits(['update:modelValue', 'close', 'printed']);

const printSignature = ref(false);
const previewStageRef = ref(null);
const previewScale = ref(1);

// 210mm at 96dpi ≈ 793.7px, 297mm ≈ 1122.5px
const A4_PX_W = 794;
const A4_PX_H = 1123;

function updatePreviewScale() {
  if (!previewStageRef.value) return;
  const availW = previewStageRef.value.clientWidth - 32;
  if (availW > 0) {
    previewScale.value = Math.min(1, availW / A4_PX_W);
  }
}

function syncPrintSignatureDefault() {
  if (!props.slipData?.signature_image) {
    printSignature.value = false;
  } else if (props.slipData?.print_signature_default !== undefined) {
    printSignature.value = !!props.slipData.print_signature_default;
  } else {
    printSignature.value = true;
  }
}

onMounted(() => {
  syncPrintSignatureDefault();
  window.addEventListener('resize', updatePreviewScale);
});

onUnmounted(() => {
  window.removeEventListener('resize', updatePreviewScale);
});

watch(
  () => props.modelValue,
  async (val) => {
    if (val && props.slipData) {
      syncPrintSignatureDefault();
      await nextTick();
      updatePreviewScale();
    }
  }
);

function handlePrint() {
  printSlip(() => {
    emit('printed');
  });
}

function handleClose() {
  emit('update:modelValue', false);
  emit('close');
}

const formattedReceivedDate = computed(() =>
  props.slipData ? formatReceivedDate(props.slipData.received_date || props.slipData.date_submitted) : ''
);
const formattedCopies = computed(() => {
  if (!props.slipData?.copies) return 'One (1)';
  const n = parseInt(props.slipData.copies, 10) || 1;
  return `${numberToWords(n)} (${n})`;
});
const declarantDisplayName = computed(
  () => props.slipData?.declarant_name || props.slipData?.declarantName || '—'
);
</script>

<template>
  <Teleport to="body">
    <Transition name="modal-fade">
      <div
        v-if="modelValue"
        class="slip-modal-root fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
        @click="handleClose"
      >
        <div
          class="slip-modal-card bg-white rounded-xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden"
          @click.stop
        >
          <!-- Sticky Screen-Only Controls Header -->
          <div class="no-print sticky top-0 z-20 bg-white border-b border-border px-5 py-3 space-y-2">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <label class="flex items-center gap-2 text-sm text-text-primary cursor-pointer select-none">
                <input
                  type="checkbox"
                  v-model="printSignature"
                  class="w-4 h-4 rounded border-border text-primary focus:ring-primary"
                  :disabled="!slipData?.signature_image"
                />
                <span>Include saved signature</span>
                <span v-if="!slipData?.signature_image" class="text-xs text-text-secondary">(No signature saved)</span>
              </label>

              <div class="flex items-center gap-2">
                <button @click="handlePrint" class="btn-primary flex items-center gap-2">
                  <Printer class="w-4 h-4" />
                  Print Slip
                </button>
                <button @click="handleClose" class="btn-secondary flex items-center gap-1.5">
                  <X class="w-4 h-4" />
                  Close
                </button>
              </div>
            </div>

            <div class="flex items-center gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
              <Info class="w-3.5 h-3.5 flex-shrink-0 text-amber-600" />
              <span>In print dialog &gt; More settings, turn off <strong>Headers and footers</strong>, <strong>Margins: None</strong>.</span>
            </div>
          </div>

          <!-- Preview Stage (scaled to fit modal width, zero horizontal scroll) -->
          <div
            ref="previewStageRef"
            class="slip-preview-stage flex-1 overflow-y-auto overflow-x-hidden bg-gray-100 p-4 flex justify-center"
          >
            <div
              class="slip-scale-box"
              :style="{
                width: `${A4_PX_W * previewScale}px`,
                height: `${A4_PX_H * previewScale}px`,
              }"
            >
              <!-- Exact Single A4 Portrait Page (210mm x 297mm) -->
              <div
                id="slip-print-content"
                class="slip-page"
                :style="{ transform: `scale(${previewScale})` }"
              >
                <!-- Confined Watermark (strictly inside slip-page, behind content) -->
                <div class="slip-watermark" aria-hidden="true">
                  <img src="/ccb-logo.png" alt="" class="slip-watermark-img" />
                </div>

                <!-- Confined Corner Markers (inside 210x297mm box, clear of 15mm content padding) -->
                <div class="slip-corner slip-corner-tl" aria-hidden="true">CONFIDENTIAL DOCUMENT</div>
                <div class="slip-corner slip-corner-tr" aria-hidden="true">CODE OF CONDUCT BUREAU</div>
                <div class="slip-corner slip-corner-bl" aria-hidden="true">CONFIDENTIAL DOCUMENT</div>
                <div class="slip-corner slip-corner-br" aria-hidden="true">CODE OF CONDUCT BUREAU</div>

                <!-- Slip Foreground Content -->
                <div class="slip-body">
                  <!-- Centered Logo + Official Header -->
                  <div class="slip-header">
                    <img src="/ccb-logo.png" alt="Code of Conduct Bureau Logo" class="slip-logo" />
                    <p class="slip-presidency">THE PRESIDENCY</p>
                    <p class="slip-bureau">CODE OF CONDUCT BUREAU</p>
                    <p class="slip-address">FEDERAL SECRETARIAT COMPLEX</p>
                    <p class="slip-address">P.M.B. 155, ABUJA F.C.T.</p>
                    <p class="slip-address">TEL: +234 (0) 708 374 2283 &bull; E-mail: chairmanccb@ccb.gov.ng</p>
                  </div>

                  <!-- SECRET + FORM CCB 1 Pill -->
                  <div class="slip-badges">
                    <span class="slip-secret">SECRET</span>
                    <span class="slip-form-pill">FORM CCB 1</span>
                    <span class="slip-spacer" aria-hidden="true"></span>
                  </div>

                  <!-- Title -->
                  <h2 class="slip-title">ACKNOWLEDGEMENT SLIP</h2>

                  <!-- Dotted-line Official Fields -->
                  <div class="slip-fields">
                    <!-- Declarant ID -->
                    <div class="slip-row">
                      <span class="slip-label">Declarant ID:</span>
                      <span class="slip-line slip-ref">{{ slipData?.reference_no || '—' }}</span>
                    </div>

                    <!-- Received From + Rank (fits comfortably within padding, zero overflow) -->
                    <div class="slip-row">
                      <span class="slip-label">Received From:</span>
                      <span class="slip-line slip-name">{{ declarantDisplayName }}</span>
                      <span class="slip-dash">-</span>
                      <span class="slip-line slip-rank">{{ slipData?.rank || '—' }}</span>
                    </div>

                    <!-- of [Organization] -->
                    <div class="slip-row">
                      <span class="slip-label">of</span>
                      <span class="slip-line">{{ slipData?.organization || '—' }}</span>
                    </div>

                    <!-- Copies of FORM CCB - 1 -->
                    <div class="slip-row">
                      <span class="slip-label">Copies of FORM CCB - 1:</span>
                      <span class="slip-line slip-copies">{{ formattedCopies }}</span>
                    </div>

                    <!-- Date Received (same typography weight/size as fields) -->
                    <div class="slip-row">
                      <span class="slip-label">Date Received:</span>
                      <span class="slip-line slip-date">{{ formattedReceivedDate || '—' }}</span>
                    </div>
                  </div>

                  <!-- Issuing Authority Section -->
                  <div class="slip-authority">
                    <p class="slip-authority-title">ISSUING AUTHORITY</p>

                    <div class="slip-sig-block">
                      <div class="slip-sig-row">
                        <span class="slip-sig-label">Signature:</span>
                        <div class="slip-sig-area">
                          <img
                            v-if="printSignature && slipData?.signature_image"
                            :src="slipData.signature_image"
                            alt="Issuing Authority Signature"
                            class="slip-sig-img"
                          />
                        </div>
                      </div>

                      <div class="slip-sig-row">
                        <span class="slip-sig-label">Name:</span>
                        <span class="slip-line">{{ slipData?.issuing_authority_name || '' }}</span>
                      </div>

                      <div v-if="slipData?.issuing_authority_title" class="slip-sig-row">
                        <span class="slip-sig-label">Title:</span>
                        <span class="slip-line">{{ slipData.issuing_authority_title }}</span>
                      </div>

                      <div class="slip-sig-row">
                        <span class="slip-sig-label">Date:</span>
                        <span class="slip-line">{{ formattedReceivedDate || '' }}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-fade-enter-active,
.modal-fade-leave-active {
  transition: opacity 0.18s ease;
}
.modal-fade-enter-from,
.modal-fade-leave-to {
  opacity: 0;
}

.slip-scale-box {
  position: relative;
  flex-shrink: 0;
}

.slip-page {
  position: relative;
  width: 210mm;
  height: 297mm;
  padding: 15mm;
  box-sizing: border-box;
  overflow: hidden;
  background: #ffffff;
  color: #111827;
  font-family: Arial, Helvetica, sans-serif;
  transform-origin: top left;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.14);
}

/* Confined Watermark */
.slip-watermark {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  user-select: none;
  z-index: 0;
  opacity: 0.05;
  overflow: hidden;
}

.slip-watermark-img {
  width: 115mm;
  height: 115mm;
  object-fit: contain;
}

/* Confined Corner Markers */
.slip-corner {
  position: absolute;
  font-size: 7.5pt;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  pointer-events: none;
  user-select: none;
  z-index: 1;
}

.slip-corner-tl {
  top: 6mm;
  left: 12mm;
  color: #b91c1c;
}
.slip-corner-tr {
  top: 6mm;
  right: 12mm;
  color: #14532d;
}
.slip-corner-bl {
  bottom: 6mm;
  left: 12mm;
  color: #b91c1c;
}
.slip-corner-br {
  bottom: 6mm;
  right: 12mm;
  color: #14532d;
}

/* Foreground Content */
.slip-body {
  position: relative;
  z-index: 2;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 4mm 2mm 6mm 2mm;
  box-sizing: border-box;
}

.slip-header {
  text-align: center;
}

.slip-logo {
  width: 22mm;
  height: 22mm;
  object-fit: contain;
  margin: 0 auto 2.5mm auto;
  display: block;
}

.slip-presidency {
  margin: 0;
  font-size: 10pt;
  font-weight: 700;
  color: #b91c1c;
  letter-spacing: 0.18em;
}

.slip-bureau {
  margin: 1mm 0 2mm 0;
  font-size: 17pt;
  font-weight: 800;
  color: #14532d;
  letter-spacing: 0.1em;
  line-height: 1.15;
}

.slip-address {
  margin: 0.6mm 0;
  font-size: 8.5pt;
  color: #374151;
}

.slip-badges {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 4mm;
}

.slip-secret {
  font-size: 10pt;
  font-weight: 700;
  color: #b91c1c;
  letter-spacing: 0.12em;
  width: 34mm;
}

.slip-form-pill {
  display: inline-block;
  padding: 2mm 7mm;
  background: #14532d;
  color: #ffffff;
  font-size: 10pt;
  font-weight: 700;
  letter-spacing: 0.1em;
  border-radius: 999px;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}

.slip-spacer {
  width: 34mm;
}

.slip-title {
  text-align: center;
  margin: 4mm 0 2mm 0;
  font-size: 13pt;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: #111827;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.slip-fields {
  display: flex;
  flex-direction: column;
  gap: 6.5mm;
  margin: 4mm 0;
  font-size: 10.5pt;
}

.slip-row {
  display: flex;
  align-items: baseline;
  gap: 2.5mm;
  width: 100%;
  min-width: 0;
}

.slip-label {
  flex-shrink: 0;
  color: #374151;
  font-weight: 500;
  white-space: nowrap;
}

.slip-line {
  flex: 1 1 0%;
  min-width: 0;
  border-bottom: 1.5px dotted #4b5563;
  padding: 0 2mm 1mm 2mm;
  font-weight: 600;
  color: #111827;
  overflow-wrap: break-word;
  word-break: break-word;
}

.slip-ref {
  font-family: 'Courier New', Courier, monospace;
  font-size: 11.5pt;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: #14532d;
}

.slip-name {
  flex: 1.4 1 0%;
}

.slip-dash {
  flex-shrink: 0;
  color: #4b5563;
}

.slip-rank {
  flex: 0.85 1 0%;
}

.slip-copies,
.slip-date {
  font-weight: 600;
  font-size: 10.5pt;
}

/* Issuing Authority */
.slip-authority {
  border-top: 1px solid #9ca3af;
  padding-top: 5mm;
  margin-top: 4mm;
}

.slip-authority-title {
  text-align: center;
  margin: 0 0 5mm 0;
  font-size: 11pt;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: #111827;
}

.slip-sig-block {
  display: flex;
  flex-direction: column;
  gap: 5.5mm;
  max-width: 135mm;
  margin: 0 auto;
  font-size: 10.5pt;
}

.slip-sig-row {
  display: flex;
  align-items: flex-end;
  gap: 3mm;
  width: 100%;
}

.slip-sig-label {
  width: 24mm;
  flex-shrink: 0;
  color: #374151;
  font-weight: 500;
}

.slip-sig-area {
  flex: 1;
  height: 18mm;
  border-bottom: 1.5px dotted #4b5563;
  display: flex;
  align-items: flex-end;
  justify-content: flex-start;
  padding: 0 2mm 1mm 2mm;
  box-sizing: border-box;
}

.slip-sig-img {
  max-height: 16mm;
  max-width: 65mm;
  object-fit: contain;
  display: block;
}

/* Exact Single A4 Page Print Override */
@media print {
  .slip-modal-root {
    position: static !important;
    inset: auto !important;
    background: transparent !important;
    padding: 0 !important;
    margin: 0 !important;
    display: block !important;
    width: 210mm !important;
    height: 297mm !important;
    overflow: hidden !important;
  }

  .slip-modal-card {
    max-width: none !important;
    max-height: none !important;
    width: 210mm !important;
    height: 297mm !important;
    border-radius: 0 !important;
    box-shadow: none !important;
    overflow: hidden !important;
    display: block !important;
  }

  .slip-preview-stage {
    padding: 0 !important;
    background: white !important;
    overflow: hidden !important;
    display: block !important;
  }

  .slip-scale-box {
    width: 210mm !important;
    height: 297mm !important;
  }

  .slip-page {
    transform: none !important;
    box-shadow: none !important;
    margin: 0 !important;
    width: 210mm !important;
    height: 297mm !important;
    padding: 15mm !important;
    overflow: hidden !important;
    page-break-after: avoid !important;
    page-break-inside: avoid !important;
  }
}
</style>
