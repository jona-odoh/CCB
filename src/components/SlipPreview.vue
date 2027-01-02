<script setup>
import { ref, onMounted, onUnmounted, computed, watch, nextTick } from 'vue';
import { Printer, X, Info } from 'lucide-vue-next';
import { formatReceivedDate, numberToWords, DEFAULT_SLIP_HEADER } from '@/services/slip';
import { printSlip } from '@/services/print';

const props = defineProps(['modelValue', 'slipData']);
const emit = defineEmits(['update:modelValue', 'close', 'printed']);

const printSignature = ref(false);
const copiesOnPage = ref(2); // 2 (default, matches original 2-up sheet) or 1 (top half only)
const previewStageRef = ref(null);
const previewScale = ref(1);

// 210mm x 297mm at 96dpi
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

const slipIndices = computed(() => (copiesOnPage.value === 2 ? [0, 1] : [0]));

const formattedReceivedDate = computed(() =>
  props.slipData ? formatReceivedDate(props.slipData.received_date || props.slipData.date_submitted) : ''
);

const formattedCopies = computed(() => {
  const n = parseInt(props.slipData?.copies, 10) || 1;
  return `${numberToWords(n)} (${n})`;
});

const receivedFromText = computed(() => {
  const name = (props.slipData?.declarant_name || props.slipData?.declarantName || '').trim();
  const rank = (props.slipData?.rank || '').trim();
  if (name && rank) return `${name} - ${rank}`;
  return name || '—';
});

// Auto-shrink single-line "Name - Rank" so it never wraps or clips inside half-A4 width
const receivedFromFontSize = computed(() => {
  const len = receivedFromText.value.length;
  if (len <= 28) return '13.5pt';
  if (len <= 38) return '12pt';
  if (len <= 48) return '10.5pt';
  if (len <= 58) return '9.5pt';
  return '8.5pt';
});

const organizationText = computed(() => (props.slipData?.organization || '—').trim());

const organizationFontSize = computed(() => {
  const len = organizationText.value.length;
  if (len <= 36) return '13.5pt';
  if (len <= 50) return '11.5pt';
  if (len <= 64) return '10pt';
  return '9pt';
});

const headerLine1 = computed(
  () => props.slipData?.office_address_line1 || DEFAULT_SLIP_HEADER.office_address_line1
);
const headerLine2 = computed(
  () => props.slipData?.office_address_line2 || DEFAULT_SLIP_HEADER.office_address_line2
);
const headerPhone = computed(
  () => props.slipData?.office_phone || DEFAULT_SLIP_HEADER.office_phone
);
const headerEmail = computed(
  () => props.slipData?.office_email || DEFAULT_SLIP_HEADER.office_email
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
              <div class="flex flex-wrap items-center gap-4">
                <!-- Copies on page toggle -->
                <div class="flex items-center gap-2 text-sm text-text-primary">
                  <span class="font-medium">Copies on page:</span>
                  <div class="inline-flex rounded-lg border border-border overflow-hidden">
                    <button
                      type="button"
                      @click="copiesOnPage = 2"
                      :class="[
                        'px-2.5 py-1 text-xs font-medium transition-colors',
                        copiesOnPage === 2 ? 'bg-primary text-white' : 'bg-white text-text-secondary hover:bg-gray-50',
                      ]"
                    >
                      2 (Original)
                    </button>
                    <button
                      type="button"
                      @click="copiesOnPage = 1"
                      :class="[
                        'px-2.5 py-1 text-xs font-medium border-l border-border transition-colors',
                        copiesOnPage === 1 ? 'bg-primary text-white' : 'bg-white text-text-secondary hover:bg-gray-50',
                      ]"
                    >
                      1 (Top Half)
                    </button>
                  </div>
                </div>

                <!-- Signature toggle -->
                <label class="flex items-center gap-2 text-sm text-text-primary cursor-pointer select-none">
                  <input
                    type="checkbox"
                    v-model="printSignature"
                    class="w-4 h-4 rounded border-border text-primary focus:ring-primary"
                    :disabled="!slipData?.signature_image"
                  />
                  <span>Include saved signature</span>
                  <span v-if="!slipData?.signature_image" class="text-xs text-text-secondary">(None saved)</span>
                </label>
              </div>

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
              <span>In print dialog &gt; More settings, turn off <strong>Headers and footers</strong>, <strong>Margins: None</strong>, and enable <strong>Background graphics</strong>.</span>
            </div>
          </div>

          <!-- Preview Stage (full A4 page scaled to fit modal width, zero horizontal scroll) -->
          <div
            ref="previewStageRef"
            class="slip-preview-stage flex-1 overflow-y-auto overflow-x-hidden bg-gray-200 p-4 flex justify-center"
          >
            <div
              class="slip-scale-box"
              :style="{
                width: `${A4_PX_W * previewScale}px`,
                height: `${A4_PX_H * previewScale}px`,
              }"
            >
              <!-- Exact Single A4 Portrait Sheet (210mm x 297mm) -->
              <div
                id="slip-print-content"
                class="slip-sheet"
                :style="{ transform: `scale(${previewScale})` }"
              >
                <!-- Full-height left green dotted perforation (~10mm from left) -->
                <div class="sheet-perf-v" aria-hidden="true"></div>

                <!-- Horizontal green dotted perforation at mid-page (148.5mm) -->
                <div class="sheet-perf-h" aria-hidden="true"></div>

                <!-- Two Half-A4 Slip Halves (210mm x 148.5mm each) -->
                <section
                  v-for="idx in slipIndices"
                  :key="idx"
                  class="slip-half"
                >
                  <!-- Confined Upper Watermark: Light-grey World Map SVG -->
                  <div class="half-wm-map" aria-hidden="true">
                    <svg viewBox="0 0 800 360" xmlns="http://www.w3.org/2000/svg" class="w-full h-full">
                      <g fill="#9ca3af">
                        <path d="M55,60 L125,44 L195,50 L235,78 L220,108 L190,130 L178,155 L155,170 L135,152 L118,128 L88,112 L65,92 Z" />
                        <path d="M235,28 L290,22 L305,50 L272,68 L244,54 Z" />
                        <path d="M180,185 L228,195 L258,232 L245,278 L218,325 L196,334 L188,292 L175,248 L168,212 Z" />
                        <path d="M352,58 L408,45 L462,55 L475,82 L448,106 L412,114 L372,110 L354,90 Z" />
                        <path d="M362,126 L422,120 L470,142 L488,185 L468,238 L438,288 L412,294 L392,248 L378,205 L350,174 L348,144 Z" />
                        <path d="M472,50 L565,38 L662,48 L722,78 L715,124 L668,152 L628,176 L595,170 L562,178 L525,160 L488,134 L476,94 Z" />
                        <path d="M625,192 L658,198 L685,214 L660,222 L622,210 Z" />
                        <path d="M635,244 L705,238 L732,268 L718,302 L675,306 L642,286 Z" />
                      </g>
                      <g stroke="#9ca3af" stroke-width="0.8" fill="none" opacity="0.5">
                        <ellipse cx="400" cy="180" rx="355" ry="155" />
                        <line x1="45" y1="180" x2="755" y2="180" />
                        <line x1="400" y1="25" x2="400" y2="335" />
                      </g>
                    </svg>
                  </div>

                  <!-- Confined Lower Watermark: Faint Scales of Justice SVG -->
                  <div class="half-wm-scales" aria-hidden="true">
                    <svg viewBox="0 0 240 240" xmlns="http://www.w3.org/2000/svg" class="w-full h-full">
                      <g stroke="#6b7280" fill="none" stroke-linecap="round" stroke-linejoin="round">
                        <circle cx="120" cy="30" r="8" fill="#6b7280" />
                        <line x1="120" y1="38" x2="120" y2="196" stroke-width="7" />
                        <path d="M88,196 L152,196 L164,212 L76,212 Z" fill="#6b7280" />
                        <rect x="66" y="212" width="108" height="10" rx="3" fill="#6b7280" />
                        <path d="M36,68 Q120,48 204,68" stroke-width="6" />
                        <line x1="46" y1="68" x2="26" y2="132" stroke-width="2.5" />
                        <line x1="46" y1="68" x2="66" y2="132" stroke-width="2.5" />
                        <path d="M18,132 L74,132 Q46,162 18,132 Z" fill="#6b7280" stroke-width="2" />
                        <line x1="194" y1="68" x2="174" y2="132" stroke-width="2.5" />
                        <line x1="194" y1="68" x2="214" y2="132" stroke-width="2.5" />
                        <path d="M166,132 L222,132 Q194,162 166,132 Z" fill="#6b7280" stroke-width="2" />
                      </g>
                    </svg>
                  </div>

                  <!-- Foreground Content -->
                  <div class="half-content">
                    <!-- Header -->
                    <div class="h-header">
                      <img src="/ccb-logo.png" alt="Code of Conduct Bureau Logo" class="h-logo" />
                      <p class="h-presidency">THE PRESIDENCY</p>
                      <p class="h-bureau">CODE OF CONDUCT BUREAU</p>
                      <div class="h-address">
                        <p>{{ headerLine1 }}</p>
                        <p>{{ headerLine2 }}</p>
                        <p>TEL: {{ headerPhone }}</p>
                        <p>E-mail: {{ headerEmail }}</p>
                      </div>
                      <p class="h-secret">SECRET</p>
                      <div class="h-badge-wrap">
                        <span class="h-badge">FORM CCB 1</span>
                      </div>
                      <h2 class="h-title">ACKNOWLEDGEMENT SLIP</h2>
                    </div>

                    <!-- Fields -->
                    <div class="h-fields">
                      <div class="h-row">
                        <span class="h-label">Declarant ID:</span>
                        <span class="h-dotted h-val-id">{{ slipData?.reference_no || '' }}</span>
                      </div>

                      <div class="h-row">
                        <span class="h-label">Received From:</span>
                        <span
                          class="h-dotted h-val-serif h-val-nowrap"
                          :style="{ fontSize: receivedFromFontSize }"
                        >{{ receivedFromText }}</span>
                      </div>

                      <div class="h-row">
                        <span class="h-label">of</span>
                        <span
                          class="h-dotted h-val-serif h-val-center"
                          :style="{ fontSize: organizationFontSize }"
                        >{{ organizationText }}</span>
                      </div>

                      <div class="h-row">
                        <span class="h-label">Copies of FORM CCB - 1</span>
                        <span class="h-dotted h-val-serif h-val-center h-val-copies">{{ formattedCopies }}</span>
                      </div>
                    </div>

                    <!-- Issuing Authority -->
                    <div class="h-authority">
                      <p class="h-auth-heading">ISSUING AUTHORITY</p>
                      <div class="h-auth-fields">
                        <div class="h-sig-row">
                          <span class="h-label h-auth-label">Signature:</span>
                          <div class="h-sig-line">
                            <img
                              v-if="printSignature && slipData?.signature_image"
                              :src="slipData.signature_image"
                              alt="Issuing Authority Signature"
                              class="h-sig-img"
                            />
                          </div>
                        </div>

                        <div class="h-row">
                          <span class="h-label h-auth-label">Name:</span>
                          <span class="h-dotted h-val-auth">{{ slipData?.issuing_authority_name || '' }}</span>
                        </div>

                        <div class="h-row">
                          <span class="h-label h-auth-label">Date:</span>
                          <span class="h-dotted h-val-auth">{{ formattedReceivedDate || '' }}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>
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

/* Exact A4 Portrait Sheet (210mm x 297mm) */
.slip-sheet {
  position: relative;
  width: 210mm;
  height: 297mm;
  box-sizing: border-box;
  overflow: hidden;
  background: #ffffff;
  color: #000000;
  font-family: Arial, Helvetica, sans-serif;
  transform-origin: top left;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.16);
}

/* Full-height left green dotted perforation (~10mm from left edge) */
.sheet-perf-v {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 10mm;
  border-left: 2pt dotted #0b5d3b;
  pointer-events: none;
  z-index: 4;
}

/* Horizontal green dotted perforation at mid-page (148.5mm) */
.sheet-perf-h {
  position: absolute;
  left: 0;
  right: 0;
  top: 148.5mm;
  border-top: 2pt dotted #0b5d3b;
  pointer-events: none;
  z-index: 4;
}

/* Each Half-A4 Slip: 210mm x 148.5mm */
.slip-half {
  position: relative;
  width: 210mm;
  height: 148.5mm;
  padding: 5mm 12mm 5mm 16mm;
  box-sizing: border-box;
  overflow: hidden;
}

/* Confined Per-Half Watermarks */
.half-wm-map {
  position: absolute;
  top: 5mm;
  left: 16mm;
  right: 12mm;
  height: 58mm;
  opacity: 0.11;
  pointer-events: none;
  user-select: none;
  z-index: 0;
}

.half-wm-scales {
  position: absolute;
  top: 66mm;
  left: 52%;
  transform: translateX(-50%);
  width: 66mm;
  height: 66mm;
  opacity: 0.11;
  pointer-events: none;
  user-select: none;
  z-index: 0;
}

.half-content {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  height: 100%;
}

/* Header (measured from page 21) */
.h-header {
  text-align: center;
}

.h-logo {
  width: 13mm;
  height: 13mm;
  object-fit: contain;
  display: block;
  margin: 0 auto 0.8mm auto;
}

.h-presidency {
  margin: 0;
  font-family: 'Arial Black', Arial, Helvetica, sans-serif;
  font-size: 9.5pt;
  font-weight: 900;
  color: #cc0000;
  letter-spacing: 0.6px;
  line-height: 1.15;
}

.h-bureau {
  margin: 0.5mm 0 1mm 0;
  font-family: Verdana, Arial, Helvetica, sans-serif;
  font-size: 15.5pt;
  font-weight: 700;
  color: #0b5d3b;
  letter-spacing: 3.5px;
  line-height: 1.12;
  white-space: nowrap;
}

.h-address {
  font-family: Arial, Helvetica, sans-serif;
  font-size: 7pt;
  font-weight: 400;
  color: #111111;
  line-height: 1.2;
}

.h-address p {
  margin: 0;
}

.h-secret {
  margin: 1.6mm 0 1.2mm 0;
  font-family: 'Arial Black', Arial, Helvetica, sans-serif;
  font-size: 9pt;
  font-weight: 900;
  color: #cc0000;
  letter-spacing: 1px;
  line-height: 1.1;
}

.h-badge-wrap {
  display: flex;
  justify-content: center;
  margin-bottom: 1.6mm;
}

.h-badge {
  display: inline-block;
  background: #0b5d3b;
  color: #ffffff;
  font-family: 'Arial Black', Arial, Helvetica, sans-serif;
  font-size: 9pt;
  font-weight: 900;
  letter-spacing: 1px;
  padding: 1mm 9mm;
  clip-path: polygon(8% 0%, 92% 0%, 100% 50%, 92% 100%, 8% 100%, 0% 50%);
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}

.h-title {
  margin: 0;
  font-family: Calibri, Arial, Helvetica, sans-serif;
  font-size: 15pt;
  font-weight: 700;
  letter-spacing: 1.5px;
  color: #000000;
  line-height: 1.1;
}

/* Main Fields (page 21 pitch ~7.5–8mm) */
.h-fields {
  margin-top: 3mm;
  display: flex;
  flex-direction: column;
  gap: 2.8mm;
  padding: 0 6mm;
}

.h-row {
  display: flex;
  align-items: baseline;
  gap: 2mm;
  width: 100%;
  min-width: 0;
}

.h-label {
  font-family: Arial, Helvetica, sans-serif;
  font-size: 9.5pt;
  font-weight: 400;
  color: #000000;
  flex-shrink: 0;
  white-space: nowrap;
}

.h-dotted {
  flex: 1 1 0%;
  min-width: 0;
  border-bottom: 1.8pt dotted #000000;
  padding: 0 1.5mm 0.4mm 1.5mm;
  color: #000000;
  line-height: 1.08;
}

.h-val-id {
  font-family: Arial, Helvetica, sans-serif;
  font-size: 13.5pt;
  font-weight: 400;
  letter-spacing: 0.4px;
  text-align: center;
}

.h-val-serif {
  font-family: 'Times New Roman', Georgia, serif;
  font-weight: 400;
}

.h-val-nowrap {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: center;
}

.h-val-center {
  text-align: center;
}

.h-val-copies {
  font-size: 13.5pt;
}

/* Issuing Authority Block */
.h-authority {
  margin-top: 3.5mm;
  padding: 0 6mm;
}

.h-auth-heading {
  text-align: center;
  margin: 0 0 1.5mm 0;
  font-family: Verdana, Arial, Helvetica, sans-serif;
  font-size: 10.5pt;
  font-weight: 700;
  letter-spacing: 1.2px;
  color: #000000;
  line-height: 1.15;
}

.h-auth-fields {
  display: flex;
  flex-direction: column;
  gap: 2.6mm;
}

.h-auth-label {
  width: 19mm;
}

.h-sig-row {
  display: flex;
  align-items: flex-end;
  gap: 2mm;
  width: 100%;
}

.h-sig-line {
  flex: 1;
  height: 10.5mm;
  border-bottom: 1.8pt dotted #000000;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding-bottom: 0.5mm;
  box-sizing: border-box;
  overflow: hidden;
}

.h-sig-img {
  max-height: 10mm;
  max-width: 45mm;
  object-fit: contain;
  display: block;
}

.h-val-auth {
  font-family: 'Times New Roman', Georgia, serif;
  font-size: 12.5pt;
  font-weight: 400;
  text-align: center;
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
    background: #ffffff !important;
    overflow: hidden !important;
    display: block !important;
  }

  .slip-scale-box {
    width: 210mm !important;
    height: 297mm !important;
  }

  .slip-sheet {
    transform: none !important;
    box-shadow: none !important;
    margin: 0 !important;
    width: 210mm !important;
    height: 297mm !important;
    overflow: hidden !important;
    page-break-after: avoid !important;
    page-break-inside: avoid !important;
  }
}
</style>
