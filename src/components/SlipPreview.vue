<script setup>
import { ref, onMounted, computed, watch } from 'vue';
import { Printer, X, Check } from 'lucide-vue-next';
import { generateQRCode, formatReceivedDate, numberToWords } from '@/services/slip';

/**
 * @typedef {Object} SlipData
 * @property {string} reference_no
 * @property {string} date_submitted
 * @property {string} received_date
 * @property {string} declarant_name
 * @property {string} staff_id
 * @property {string} rank
 * @property {string} grade_level
 * @property {string} organization
 * @property {string} department
 * @property {string} declaration_type
 * @property {string} form_serial_number
 * @property {string|null} next_due_date
 * @property {string} received_by_name
 * @property {string} office_name
 * @property {number} copies
 * @property {string} issuing_authority_name
 * @property {string} issuing_authority_title
 * @property {string} signature_image
 * @property {boolean} print_signature
 */

const props = defineProps([
  'modelValue',
  'slipData',
]);
const emit = defineEmits(['update:modelValue', 'close', 'printed']);

const qrCodeDataUrl = ref('');
const isGeneratingQR = ref(false);
const printSignature = ref(false);
const watermarkLoaded = ref(false);

/** @type {HTMLImageElement|null} */
let watermarkImg = null;

async function generateQR() {
  if (!props.slipData) return;
  isGeneratingQR.value = true;
  try {
    qrCodeDataUrl.value = await generateQRCode(
      props.slipData.reference_no,
      props.slipData.declarant_name,
      props.slipData.date_submitted
    );
  } catch (error) {
    console.error('QR code generation failed:', error);
  } finally {
    isGeneratingQR.value = false;
  }
}

function loadWatermark() {
  watermarkImg = new Image();
  watermarkImg.src = '/ccb-logo.png';
  watermarkImg.onload = () => { watermarkLoaded.value = true; };
  watermarkImg.onerror = () => { watermarkLoaded.value = false; };
}

onMounted(() => {
  if (props.slipData?.print_signature_default !== undefined) {
    printSignature.value = props.slipData.print_signature_default;
  } else {
    printSignature.value = true;
  }
  generateQR();
  loadWatermark();
});

watch(() => props.modelValue, (val) => {
  if (val && props.slipData) {
    generateQR();
  }
});

function handlePrint() {
  const printContent = document.getElementById('slip-print-content');
  if (printContent) {
    printContent.focus();
  }
  window.print();
  emit('printed');
}

function handleClose() {
  emit('update:modelValue', false);
  emit('close');
}

const formattedReceivedDate = computed(() => props.slipData ? formatReceivedDate(props.slipData.received_date || props.slipData.date_submitted) : '');
const formattedNextDueDate = computed(() => {
  if (!props.slipData?.next_due_date) return 'N/A (Exit Declaration)';
  return formatReceivedDate(props.slipData.next_due_date);
});
const formattedCopies = computed(() => {
  if (!props.slipData?.copies) return 'One (1)';
  const n = parseInt(props.slipData.copies, 10);
  return `${numberToWords(n)} (${n})`;
});
</script>

<template>
  <Transition name="modal-fade">
    <div
      v-if="modelValue"
      class="modal-overlay"
      @click="handleClose"
    >
      <div class="modal-content max-w-[210mm] max-h-[90vh] flex flex-col" @click.stop>
        <!-- Header with actions (not printed) -->
        <div class="modal-header no-print flex flex-row-reverse gap-2 p-4 border-b border-border">
          <label class="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              v-model="printSignature"
              class="w-4 h-4 rounded border-border text-primary focus:ring-primary"
              :disabled="!slipData?.signature_image"
            />
            <Check class="w-4 h-4 text-primary" v-if="printSignature" />
            Include saved signature
            <span v-if="!slipData?.signature_image" class="text-xs text-text-secondary">(No signature saved)</span>
          </label>
          <button
            @click="handlePrint"
            :disabled="isGeneratingQR"
            class="btn-primary flex items-center gap-2"
          >
            <Printer class="w-4 h-4" />
            Print Slip
          </button>
          <button
            @click="handleClose"
            class="btn-secondary"
          >
            <X class="w-4 h-4" />
            Close
          </button>
        </div>

        <!-- Slip Content - Print Only -->
        <div
          id="slip-print-content"
          class="slip-print flex-1 overflow-auto p-8 print-only"
          style="background: white; position: relative;"
        >
          <!-- Watermark -->
          <div
            v-if="watermarkLoaded && watermarkImg"
            class="fixed inset-0 flex items-center justify-center pointer-events-none select-none"
            style="opacity: 0.03; z-index: 0;"
            aria-hidden="true"
          >
            <img :src="watermarkImg.src" alt="" class="max-w-[60%] max-h-[60%] object-contain" />
          </div>

          <!-- Corner markers -->
          <div class="fixed top-4 left-4 text-xs font-bold text-red-600 uppercase tracking-wider select-none" style="z-index: 10;" aria-hidden="true">CONFIDENTIAL DOCUMENT</div>
          <div class="fixed top-4 right-4 text-xs font-bold text-green-900 uppercase tracking-wider select-none" style="z-index: 10;" aria-hidden="true">CODE OF CONDUCT BUREAU</div>
          <div class="fixed bottom-4 left-4 text-xs font-bold text-red-600 uppercase tracking-wider select-none" style="z-index: 10;" aria-hidden="true">CONFIDENTIAL DOCUMENT</div>
          <div class="fixed bottom-4 right-4 text-xs font-bold text-green-900 uppercase tracking-wider select-none" style="z-index: 10;" aria-hidden="true">CODE OF CONDUCT BUREAU</div>

          <div class="max-w-[190mm] mx-auto relative" style="z-index: 1;">
            <!-- Header Block -->
            <div class="flex items-start gap-6 mb-6">
              <!-- Logo -->
              <div class="flex-shrink-0 w-24 h-24 flex items-center justify-center">
                <img src="/ccb-logo.png" alt="Code of Conduct Bureau Logo" class="h-24 w-24 object-contain" />
              </div>

              <!-- Header Text -->
              <div class="flex-1 text-left pt-2">
                <p class="text-xs font-bold text-red-700 tracking-widest uppercase mb-0.5">THE PRESIDENCY</p>
                <p class="text-xl font-bold text-green-900 tracking-wider uppercase leading-tight mb-1">CODE OF CONDUCT BUREAU</p>
                <p class="text-sm font-medium text-gray-700 mt-1">
                  FEDERAL SECRETARIAT COMPLEX &bull; P.M.B. 155, ABUJA F.C.T.
                </p>
                <p class="text-sm font-medium text-gray-700">
                  TEL: +234-9-XXXXXXXX &bull; E-mail: info@ccb.gov.ng
                </p>
              </div>
            </div>

            <!-- Classification + Form Badge -->
            <div class="flex items-center justify-between mb-6">
              <div class="text-center">
                <p class="text-sm font-bold text-red-700 uppercase tracking-wider">SECRET</p>
              </div>
              <div class="flex-shrink-0">
                <span class="inline-block px-4 py-1.5 bg-green-800 text-white text-sm font-bold uppercase tracking-wider rounded">
                  FORM CCB 1
                </span>
              </div>
              <div class="w-24"></div> <!-- spacer for balance -->
            </div>

            <!-- Title -->
            <div class="text-center mb-8">
              <p class="text-lg font-bold text-gray-900 uppercase tracking-wide">ACKNOWLEDGEMENT SLIP</p>
            </div>

            <!-- Dotted-line fields -->
            <div class="space-y-5 text-sm font-medium text-gray-900">
              <!-- Declarant ID -->
              <div class="flex items-baseline gap-2">
                <span class="flex-shrink-0 w-40 text-right text-gray-600">Declarant ID:</span>
                <span class="flex-1 border-b border-gray-400 pb-1 px-2 font-mono text-lg tracking-wider text-primary">
                  {{ slipData?.reference_no || '—' }}
                </span>
              </div>

              <!-- Received From -->
              <div class="flex items-baseline gap-2">
                <span class="flex-shrink-0 w-40 text-right text-gray-600">Received From:</span>
                <span class="flex-1 border-b border-gray-400 pb-1 px-2 min-w-[180px]">
                  {{ slipData?.declarant_name || '—' }}
                </span>
                <span class="flex-shrink-0 w-16 text-center text-gray-600">-</span>
                <span class="border-b border-gray-400 pb-1 px-2 min-w-[80px] text-center">
                  {{ slipData?.rank || '—' }}
                </span>
              </div>

              <!-- Organization -->
              <div class="flex items-baseline gap-2">
                <span class="flex-shrink-0 w-40 text-right text-gray-600">of</span>
                <span class="flex-1 border-b border-gray-400 pb-1 px-2">
                  {{ slipData?.organization || '—' }}
                </span>
              </div>

              <!-- Copies -->
              <div class="flex items-baseline gap-2">
                <span class="flex-shrink-0 w-40 text-right text-gray-600">Copies of</span>
                <span class="border-b border-gray-400 pb-1 px-2 min-w-[100px] text-center">
                  FORM CCB - 1
                </span>
                <span class="flex-shrink-0 w-16 text-center text-gray-600">-</span>
                <span class="border-b border-gray-400 pb-1 px-2 min-w-[100px] text-center">
                  {{ formattedCopies }}
                </span>
              </div>
            </div>

            <!-- QR Code + Date Received -->
            <div class="flex items-start justify-between mt-10 mb-8 gap-8">
              <div class="flex-1">
                <p class="text-sm font-medium text-gray-600">Date Received:</p>
                <p class="text-lg font-bold text-gray-900 mt-1">{{ formattedReceivedDate }}</p>
              </div>
              <div class="flex-shrink-0 w-32 h-32 flex items-center justify-center bg-gray-50 rounded border border-gray-200">
                <div v-if="isGeneratingQR" class="w-full h-full flex items-center justify-center">
                  <span class="text-xs text-text-secondary">Generating...</span>
                </div>
                <img
                  v-else-if="qrCodeDataUrl"
                  :src="qrCodeDataUrl"
                  alt="QR Code"
                  class="w-28 h-28"
                />
                <div v-else class="w-full h-full flex items-center justify-center">
                  <span class="text-xs text-text-secondary">QR Code</span>
                </div>
              </div>
            </div>

            <!-- Issuing Authority Section -->
            <div class="border-t-2 border-gray-400 pt-8 mt-8">
              <p class="text-sm font-bold text-gray-900 uppercase tracking-wide mb-6 text-center">ISSUING AUTHORITY</p>

              <!-- Signature -->
              <div class="flex items-end justify-between gap-8 mb-8">
                <div class="flex-1">
                  <p class="text-sm font-medium text-gray-600 mb-2">Signature:</p>
                  <div class="relative">
                    <div
                      v-if="printSignature && slipData?.signature_image"
                      class="w-48 h-18 border border-gray-400 bg-white flex items-center justify-center"
                      style="min-height: 18mm;"
                    >
                      <img :src="slipData.signature_image" alt="Signature" class="max-h-full max-w-full object-contain" />
                    </div>
                    <div
                      v-else
                      class="w-48 h-18 border-b-2 border-gray-400 flex items-end justify-center pb-2"
                      style="min-height: 18mm;"
                    >
                      <span class="text-xs text-gray-400">Signature</span>
                    </div>
                  </div>
                </div>

                <div class="flex-1">
                  <p class="text-sm font-medium text-gray-600 mb-2">Name:</p>
                  <div class="border-b border-gray-400 pb-1 px-1 min-w-[160px]">
                    {{ slipData?.issuing_authority_name || '________________________' }}
                  </div>
                  <p class="text-xs text-gray-500 mt-1">(Issuing Authority Name)</p>
                </div>

                <div class="flex-1">
                  <p class="text-sm font-medium text-gray-600 mb-2">Date:</p>
                  <div class="border-b border-gray-400 pb-1 px-1 min-w-[120px] text-center">
                    {{ formattedReceivedDate }}
                  </div>
                  <p class="text-xs text-gray-500 mt-1">(DD/MM/YYYY)</p>
                </div>
              </div>

              <!-- Title -->
              <div class="text-center">
                <p class="text-sm font-medium text-gray-600 mb-1">Title:</p>
                <p class="font-medium text-gray-900">
                  {{ slipData?.issuing_authority_title || 'Director / Authorized Officer' }}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.modal-fade-enter-active,
.modal-fade-leave-active {
  transition: opacity 0.2s ease;
}
.modal-fade-enter-from,
.modal-fade-leave-to {
  opacity: 0;
}
.modal-fade-enter-from .modal-content,
.modal-fade-leave-to .modal-content {
  transform: scale(0.95) translateY(-10px);
}

.slip-print {
  /* A4 page setup */
  width: 210mm;
  min-height: 297mm;
  box-sizing: border-box;
}

/* Screen-only elements */
.no-print {
  display: flex !important;
}

@media print {
  .no-print {
    display: none !important;
  }
  .modal-overlay {
    background: none !important;
  }
  .modal-content {
    max-width: none !important;
    max-height: none !important;
    box-shadow: none !important;
    border: none !important;
  }
  .slip-print {
    padding: 10mm !important;
    width: 210mm !important;
    min-height: 297mm !important;
  }
  @page {
    margin: 10mm;
    size: A4 portrait;
  }
}

/* Watermark positioning for print */
@media print {
  .slip-print .fixed {
    position: fixed !important;
  }
}
</style>