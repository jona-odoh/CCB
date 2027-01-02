<script setup>
import { ref, onMounted, onUnmounted, computed, watch, nextTick } from 'vue';
import { Printer, X, Info } from 'lucide-vue-next';
import { formatReceivedDate, numberToWords, DEFAULT_SLIP_HEADER } from '@/services/slip';
import { printSlip } from '@/services/print';

const props = defineProps(['modelValue', 'slipData']);
const emit = defineEmits(['update:modelValue', 'close', 'printed']);

const printSignature = ref(false);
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

// Auto-shrink single-line "Name - Rank" so it never wraps or cuts off
const receivedFromFontSize = computed(() => {
  const len = receivedFromText.value.length;
  if (len <= 24) return '21pt';
  if (len <= 32) return '18pt';
  if (len <= 40) return '15.5pt';
  if (len <= 50) return '13.5pt';
  return '11.5pt';
});

const organizationText = computed(() => (props.slipData?.organization || '—').trim());

const organizationFontSize = computed(() => {
  const len = organizationText.value.length;
  if (len <= 34) return '20pt';
  if (len <= 46) return '17pt';
  if (len <= 60) return '14.5pt';
  return '12.5pt';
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

          <!-- Preview Stage -->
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
              <!-- Exact Single A4 Portrait Page (210mm x 297mm) -->
              <div
                id="slip-print-content"
                class="slip-page"
                :style="{ transform: `scale(${previewScale})` }"
              >
                <!-- Left Green Dotted Perforation Line (~12mm from left edge, full height) -->
                <div class="slip-perforation" aria-hidden="true"></div>

                <!-- Upper Watermark: Local Light-Grey World Map SVG (opacity ~0.12) -->
                <div class="slip-wm-map" aria-hidden="true">
                  <svg viewBox="0 0 800 400" xmlns="http://www.w3.org/2000/svg" class="w-full h-full">
                    <g fill="#9ca3af">
                      <!-- North America -->
                      <path d="M55,70 L125,52 L195,58 L235,88 L220,122 L190,145 L178,175 L155,190 L135,172 L118,145 L88,128 L65,105 Z" />
                      <!-- Greenland -->
                      <path d="M235,34 L290,26 L305,58 L272,78 L244,64 Z" />
                      <!-- South America -->
                      <path d="M180,205 L228,215 L258,255 L245,305 L218,358 L196,368 L188,322 L175,275 L168,235 Z" />
                      <!-- Europe -->
                      <path d="M352,65 L408,52 L462,62 L475,92 L448,118 L412,126 L372,122 L354,102 Z" />
                      <!-- Africa -->
                      <path d="M362,140 L422,135 L470,158 L488,205 L468,262 L438,318 L412,324 L392,272 L378,225 L350,192 L348,160 Z" />
                      <!-- Asia -->
                      <path d="M472,58 L565,45 L662,56 L722,88 L715,138 L668,168 L628,195 L595,188 L562,198 L525,178 L488,150 L476,105 Z" />
                      <!-- SE Asia / Islands -->
                      <path d="M625,212 L658,218 L685,235 L660,244 L622,232 Z" />
                      <!-- Australia -->
                      <path d="M635,268 L705,262 L732,296 L718,334 L675,338 L642,315 Z" />
                    </g>
                    <!-- Faint latitude/longitude grid -->
                    <g stroke="#9ca3af" stroke-width="0.8" fill="none" opacity="0.55">
                      <ellipse cx="400" cy="200" rx="360" ry="175" />
                      <line x1="40" y1="200" x2="760" y2="200" />
                      <line x1="400" y1="25" x2="400" y2="375" />
                      <ellipse cx="400" cy="200" rx="220" ry="175" />
                      <ellipse cx="400" cy="200" rx="100" ry="175" />
                    </g>
                  </svg>
                </div>

                <!-- Lower Watermark: Local Faint Scales of Justice SVG (opacity ~0.12) -->
                <div class="slip-wm-scales" aria-hidden="true">
                  <svg viewBox="0 0 240 240" xmlns="http://www.w3.org/2000/svg" class="w-full h-full">
                    <g stroke="#6b7280" fill="none" stroke-linecap="round" stroke-linejoin="round">
                      <!-- Central pillar & finial -->
                      <circle cx="120" cy="30" r="8" fill="#6b7280" />
                      <line x1="120" y1="38" x2="120" y2="196" stroke-width="7" />
                      <!-- Base pedestal -->
                      <path d="M88,196 L152,196 L164,212 L76,212 Z" fill="#6b7280" />
                      <rect x="66" y="212" width="108" height="10" rx="3" fill="#6b7280" />
                      <!-- Crossbeam -->
                      <path d="M36,68 Q120,48 204,68" stroke-width="6" />
                      <!-- Left pan chains & bowl -->
                      <line x1="46" y1="68" x2="26" y2="132" stroke-width="2.5" />
                      <line x1="46" y1="68" x2="66" y2="132" stroke-width="2.5" />
                      <path d="M18,132 L74,132 Q46,162 18,132 Z" fill="#6b7280" stroke-width="2" />
                      <!-- Right pan chains & bowl -->
                      <line x1="194" y1="68" x2="174" y2="132" stroke-width="2.5" />
                      <line x1="194" y1="68" x2="214" y2="132" stroke-width="2.5" />
                      <path d="M166,132 L222,132 Q194,162 166,132 Z" fill="#6b7280" stroke-width="2" />
                    </g>
                  </svg>
                </div>

                <!-- Foreground Slip Content (ends ~85% down page) -->
                <div class="slip-content">
                  <!-- Header -->
                  <div class="slip-header">
                    <img src="/ccb-logo.png" alt="Code of Conduct Bureau Logo" class="slip-logo" />
                    <p class="slip-presidency">THE PRESIDENCY</p>
                    <p class="slip-bureau">CODE OF CONDUCT BUREAU</p>
                    <div class="slip-address-block">
                      <p>{{ headerLine1 }}</p>
                      <p>{{ headerLine2 }}</p>
                      <p>TEL: {{ headerPhone }}</p>
                      <p>E-mail: {{ headerEmail }}</p>
                    </div>
                  </div>

                  <!-- SECRET + FORM CCB 1 Elongated Badge + Title -->
                  <div class="slip-subhead">
                    <p class="slip-secret">SECRET</p>
                    <div class="slip-form-badge-wrap">
                      <span class="slip-form-badge">FORM CCB 1</span>
                    </div>
                    <h2 class="slip-title">ACKNOWLEDGEMENT SLIP</h2>
                  </div>

                  <!-- Main Declaration Fields -->
                  <div class="slip-fields">
                    <!-- Declarant ID -->
                    <div class="slip-row">
                      <span class="slip-label">Declarant ID:</span>
                      <span class="slip-dotted slip-val-id">{{ slipData?.reference_no || '' }}</span>
                    </div>

                    <!-- Received From (single line, auto-shrinking serif) -->
                    <div class="slip-row">
                      <span class="slip-label">Received From:</span>
                      <span
                        class="slip-dotted slip-val-serif slip-val-nowrap"
                        :style="{ fontSize: receivedFromFontSize }"
                      >{{ receivedFromText }}</span>
                    </div>

                    <!-- of [Organization] centered -->
                    <div class="slip-row">
                      <span class="slip-label">of</span>
                      <span
                        class="slip-dotted slip-val-serif slip-val-center"
                        :style="{ fontSize: organizationFontSize }"
                      >{{ organizationText }}</span>
                    </div>

                    <!-- Copies of FORM CCB - 1 centered -->
                    <div class="slip-row">
                      <span class="slip-label">Copies of FORM CCB - 1</span>
                      <span class="slip-dotted slip-val-serif slip-val-center slip-val-copies">{{ formattedCopies }}</span>
                    </div>
                  </div>

                  <!-- Issuing Authority Block (Signature / Name / Date only) -->
                  <div class="slip-authority">
                    <p class="slip-authority-heading">ISSUING AUTHORITY</p>

                    <div class="slip-authority-fields">
                      <div class="slip-sig-row">
                        <span class="slip-label slip-auth-label">Signature:</span>
                        <div class="slip-sig-line">
                          <img
                            v-if="printSignature && slipData?.signature_image"
                            :src="slipData.signature_image"
                            alt="Issuing Authority Signature"
                            class="slip-sig-img"
                          />
                        </div>
                      </div>

                      <div class="slip-row">
                        <span class="slip-label slip-auth-label">Name:</span>
                        <span class="slip-dotted slip-val-auth">{{ slipData?.issuing_authority_name || '' }}</span>
                      </div>

                      <div class="slip-row">
                        <span class="slip-label slip-auth-label">Date:</span>
                        <span class="slip-dotted slip-val-auth">{{ formattedReceivedDate || '' }}</span>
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

/* Exact A4 Portrait Container (210mm x 297mm) */
.slip-page {
  position: relative;
  width: 210mm;
  height: 297mm;
  padding: 12mm 14mm 15mm 20mm;
  box-sizing: border-box;
  overflow: hidden;
  background: #ffffff;
  color: #000000;
  font-family: Arial, Helvetica, sans-serif;
  transform-origin: top left;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.16);
}

/* Left green dotted perforation line ~12mm from left edge, full height */
.slip-perforation {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 12mm;
  border-left: 2pt dotted #0b5d3b;
  pointer-events: none;
  z-index: 3;
}

/* Confined Watermarks (opacity ~0.12) */
.slip-wm-map {
  position: absolute;
  top: 10mm;
  left: 18mm;
  right: 10mm;
  height: 112mm;
  opacity: 0.12;
  pointer-events: none;
  user-select: none;
  z-index: 0;
}

.slip-wm-scales {
  position: absolute;
  top: 136mm;
  left: 52%;
  transform: translateX(-50%);
  width: 112mm;
  height: 112mm;
  opacity: 0.12;
  pointer-events: none;
  user-select: none;
  z-index: 0;
}

/* Foreground content: natural vertical flow ending ~85% down page */
.slip-content {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
}

.slip-header {
  text-align: center;
}

.slip-logo {
  width: 22mm;
  height: 22mm;
  object-fit: contain;
  display: block;
  margin: 0 auto 2mm auto;
}

.slip-presidency {
  margin: 0;
  font-family: Arial, Helvetica, sans-serif;
  font-size: 13pt;
  font-weight: 700;
  color: #cc0000;
  letter-spacing: 1px;
  line-height: 1.2;
}

.slip-bureau {
  margin: 1mm 0 1.5mm 0;
  font-family: Arial, Helvetica, sans-serif;
  font-size: 23.5pt;
  font-weight: 800;
  color: #0b5d3b;
  letter-spacing: 4.5px;
  line-height: 1.15;
  white-space: nowrap;
}

.slip-address-block {
  font-family: Arial, Helvetica, sans-serif;
  font-size: 9pt;
  font-weight: 400;
  color: #111111;
  line-height: 1.28;
}

.slip-address-block p {
  margin: 0;
}

.slip-subhead {
  text-align: center;
  margin-top: 5mm;
}

.slip-secret {
  margin: 0 0 3mm 0;
  font-family: Arial, Helvetica, sans-serif;
  font-size: 12pt;
  font-weight: 700;
  color: #cc0000;
  letter-spacing: 1.5px;
}

.slip-form-badge-wrap {
  display: flex;
  justify-content: center;
  margin-bottom: 4.5mm;
}

.slip-form-badge {
  display: inline-block;
  background: #0b5d3b;
  color: #ffffff;
  font-family: Arial, Helvetica, sans-serif;
  font-size: 13pt;
  font-weight: 700;
  letter-spacing: 1.5px;
  padding: 2.2mm 14mm;
  clip-path: polygon(8% 0%, 92% 0%, 100% 50%, 92% 100%, 8% 100%, 0% 50%);
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}

.slip-title {
  margin: 0;
  font-family: Arial, Helvetica, sans-serif;
  font-size: 20pt;
  font-weight: 700;
  letter-spacing: 3px;
  color: #000000;
}

/* Main Fields */
.slip-fields {
  margin-top: 11mm;
  display: flex;
  flex-direction: column;
  gap: 10mm;
}

.slip-row {
  display: flex;
  align-items: baseline;
  gap: 3mm;
  width: 100%;
  min-width: 0;
}

.slip-label {
  font-family: Arial, Helvetica, sans-serif;
  font-size: 12pt;
  font-weight: 400;
  color: #000000;
  flex-shrink: 0;
  white-space: nowrap;
}

.slip-dotted {
  flex: 1 1 0%;
  min-width: 0;
  border-bottom: 2pt dotted #000000;
  padding: 0 2mm 0.8mm 2mm;
  color: #000000;
  line-height: 1.1;
}

.slip-val-id {
  font-family: Arial, Helvetica, sans-serif;
  font-size: 22pt;
  font-weight: 400;
  letter-spacing: 0.5px;
  text-align: center;
}

.slip-val-serif {
  font-family: 'Times New Roman', Georgia, serif;
  font-weight: 400;
}

.slip-val-nowrap {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: center;
}

.slip-val-center {
  text-align: center;
}

.slip-val-copies {
  font-size: 20pt;
}

/* Issuing Authority Block */
.slip-authority {
  margin-top: 14mm;
}

.slip-authority-heading {
  text-align: center;
  margin: 0 0 8mm 0;
  font-family: Arial, Helvetica, sans-serif;
  font-size: 14pt;
  font-weight: 700;
  letter-spacing: 2px;
  color: #000000;
}

.slip-authority-fields {
  display: flex;
  flex-direction: column;
  gap: 9mm;
  max-width: 148mm;
  margin: 0 auto;
}

.slip-auth-label {
  width: 24mm;
}

.slip-sig-row {
  display: flex;
  align-items: flex-end;
  gap: 3mm;
  width: 100%;
}

.slip-sig-line {
  flex: 1;
  height: 18mm;
  border-bottom: 2pt dotted #000000;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding-bottom: 1mm;
  box-sizing: border-box;
}

.slip-sig-img {
  max-height: 17mm;
  max-width: 70mm;
  object-fit: contain;
  display: block;
}

.slip-val-auth {
  font-family: 'Times New Roman', Georgia, serif;
  font-size: 18pt;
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

  .slip-page {
    transform: none !important;
    box-shadow: none !important;
    margin: 0 !important;
    width: 210mm !important;
    height: 297mm !important;
    padding: 12mm 14mm 15mm 20mm !important;
    overflow: hidden !important;
    page-break-after: avoid !important;
    page-break-inside: avoid !important;
  }
}
</style>
