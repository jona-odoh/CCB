<script setup>
import { ref, onMounted, computed } from 'vue';
import { Printer, X, Download } from 'lucide-vue-next';
import { generateQRCode, formatDateForSlip, formatDeclarationType } from '@/services/slip';

// Type definitions as JSDoc comments
/**
 * @typedef {Object} SlipData
 * @property {string} slipNumber
 * @property {string} dateReceived
 * @property {string} declarantName
 * @property {string} staffId
 * @property {string} rank
 * @property {string} gradeLevel
 * @property {string} organization
 * @property {string} department
 * @property {string} declarationType
 * @property {string} formSerialNumber
 * @property {string|null} nextDueDate
 * @property {string} receivedBy
 * @property {string} officeName
 */
/**
 * @typedef {Object} Props
 * @property {boolean} modelValue
 * @property {SlipData|null} slipData
 */

const props = defineProps([
  'modelValue',
  'slipData',
]);
const emit = defineEmits(['update:modelValue', 'close', 'printed']);

const qrCodeDataUrl = ref('');
const isGeneratingQR = ref(false);

async function generateQR() {
  if (!props.slipData) return;
  isGeneratingQR.value = true;
  try {
    qrCodeDataUrl.value = await generateQRCode(
      props.slipData.slipNumber,
      props.slipData.declarantName,
      props.slipData.dateReceived
    );
  } catch (error) {
    console.error('QR code generation failed:', error);
  } finally {
    isGeneratingQR.value = false;
  }
}

onMounted(() => {
  generateQR();
});

watch(() => props.modelValue, (val) => {
  if (val && props.slipData) {
    generateQR();
  }
});

function handlePrint() {
  // Focus the print area and trigger print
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

const formattedDateReceived = computed(() => props.slipData ? formatDateForSlip(props.slipData.dateReceived) : '');
const formattedNextDueDate = computed(() => props.slipData && props.slipData.nextDueDate ? formatDateForSlip(props.slipData.nextDueDate) : 'N/A (Exit Declaration)');
const formattedDeclarationType = computed(() => props.slipData ? formatDeclarationType(props.slipData.declarationType) : '');
</script>

<template>
  <Transition name="modal-fade">
    <div
      v-if="modelValue"
      class="modal-overlay"
      @click="handleClose"
    >
      <div class="modal-content max-w-xl max-h-[90vh] flex flex-col" @click.stop>
        <!-- Header with actions (not printed) -->
        <div class="modal-header no-print flex flex-row-reverse gap-2">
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
          class="slip-print flex-1 overflow-auto p-6 print-only"
          style="background: white;"
        >
          <div class="max-w-md mx-auto">
            <!-- Coat of Arms Placeholder -->
            <div class="flex justify-center mb-4">
              <div class="w-20 h-20 rounded-full border-2 border-primary flex items-center justify-center bg-gray-50">
                <span class="text-primary font-bold text-lg">COAT<br><span class="text-xs">OF</span><br>ARMS</span>
              </div>
            </div>

            <!-- Header -->
            <div class="text-center mb-6 border-b-2 border-primary pb-4">
              <p class="text-xs font-bold text-primary tracking-wider uppercase mb-1">FEDERAL REPUBLIC OF NIGERIA</p>
              <p class="text-sm font-bold text-primary tracking-wider uppercase mb-1">CODE OF CONDUCT BUREAU</p>
              <p class="text-sm font-medium text-text-primary">{{ slipData?.officeName }}</p>
            </div>

            <!-- Title -->
            <div class="text-center mb-6">
              <p class="text-lg font-bold text-primary mb-1">ACKNOWLEDGEMENT SLIP</p>
              <p class="text-sm font-medium text-text-primary">Asset Declaration Form Received</p>
            </div>

            <!-- Slip Details Grid -->
            <div class="space-y-3 text-sm mb-6">
              <div class="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1">
                <span class="font-medium text-text-primary">Slip No:</span>
                <span class="font-mono font-bold text-primary">{{ slipData?.slipNumber }}</span>
              </div>
              <div class="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1">
                <span class="font-medium text-text-primary">Date Received:</span>
                <span>{{ formattedDateReceived }}</span>
              </div>
            </div>

            <!-- QR Code -->
            <div class="flex justify-center mb-6">
              <div v-if="isGeneratingQR" class="w-24 h-24 flex items-center justify-center bg-gray-100 rounded">
                <span class="text-xs text-text-secondary">Generating...</span>
              </div>
              <img
                v-else-if="qrCodeDataUrl"
                :src="qrCodeDataUrl"
                alt="QR Code"
                class="w-24 h-24"
              />
              <div v-else class="w-24 h-24 bg-gray-100 rounded flex items-center justify-center">
                <span class="text-xs text-text-secondary">QR Code</span>
              </div>
            </div>

            <!-- Declarant Details -->
            <div class="space-y-3 text-sm border-t border-border pt-4">
              <div class="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1">
                <span class="font-medium text-text-primary">Declarant Name:</span>
                <span class="border-b border-text-primary pb-0.5">{{ slipData?.declarantName }}</span>
              </div>
              <div class="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1">
                <span class="font-medium text-text-primary">Staff ID:</span>
                <span class="border-b border-text-primary pb-0.5">{{ slipData?.staffId || '—' }}</span>
              </div>
              <div class="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1">
                <span class="font-medium text-text-primary">Rank / GL:</span>
                <span class="border-b border-text-primary pb-0.5">
                  {{ slipData?.rank || '—' }} / {{ slipData?.gradeLevel || '—' }}
                </span>
              </div>
              <div class="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1">
                <span class="font-medium text-text-primary">Organization:</span>
                <span class="border-b border-text-primary pb-0.5">{{ slipData?.organization }}</span>
              </div>
              <div class="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1">
                <span class="font-medium text-text-primary">Department:</span>
                <span class="border-b border-text-primary pb-0.5">{{ slipData?.department || '—' }}</span>
              </div>
              <div class="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1">
                <span class="font-medium text-text-primary">Declaration Type:</span>
                <span class="border-b border-text-primary pb-0.5">{{ formattedDeclarationType }}</span>
              </div>
              <div class="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1">
                <span class="font-medium text-text-primary">Form Serial No:</span>
                <span class="border-b border-text-primary pb-0.5">{{ slipData?.formSerialNumber || '—' }}</span>
              </div>
              <div class="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1">
                <span class="font-medium text-text-primary">Next Due Date:</span>
                <span class="border-b border-text-primary pb-0.5">{{ formattedNextDueDate }}</span>
              </div>
            </div>

            <!-- Received By & Signature -->
            <div class="mt-8 space-y-6">
              <div class="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1">
                <span class="font-medium text-text-primary">Received By:</span>
                <span class="border-b border-text-primary pb-0.5">{{ slipData?.receivedBy }}</span>
              </div>

              <div class="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1">
                <span class="font-medium text-text-primary">Signature:</span>
                <span class="border-b border-text-primary pb-0.5 min-w-[120px]"></span>
              </div>

              <!-- Official Stamp Box -->
              <div class="flex justify-end">
                <div class="w-28 h-28 border-2 border-primary rounded-lg flex items-center justify-center bg-gray-50">
                  <span class="text-primary font-bold text-xs text-center">OFFICIAL<br>STAMP</span>
                </div>
              </div>
            </div>

            <!-- Disclaimer -->
            <div class="mt-8 pt-4 border-t border-border text-xs text-text-secondary text-center space-y-1">
              <p>This slip is evidence of submission only.</p>
              <p>It does not certify verification of contents.</p>
              <p>Keep this slip safe for future reference.</p>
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
</style>