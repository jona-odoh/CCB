<script setup>
import { ref, watch } from 'vue';

// Type definitions as JSDoc comments
/**
 * @typedef {Object} Props
 * @property {boolean} modelValue
 * @property {string} title
 * @property {'sm'|'md'|'lg'|'xl'|'full'} [size]
 * @property {boolean} [hideClose]
 * @property {boolean} [closeOnOverlayClick]
 */

const props = defineProps({
  modelValue: { type: Boolean, required: true },
  title: { type: String, required: true },
  size: { type: String, default: 'md' },
  hideClose: { type: Boolean, default: false },
  closeOnOverlayClick: { type: Boolean, default: true },
});

const emit = defineEmits(['update:modelValue', 'close']);

const isOpen = ref(props.modelValue);

watch(() => props.modelValue, (val) => {
  isOpen.value = val;
});

watch(isOpen, (val) => {
  emit('update:modelValue', val);
  if (!val) emit('close');
});

function handleOverlayClick() {
  if (props.closeOnOverlayClick) {
    isOpen.value = false;
  }
}

function handleKeydown(e) {
  if (e.key === 'Escape') {
    isOpen.value = false;
  }
}

const sizeClasses = {
  sm: 'max-w-md',
  md: 'max-w-2xl',
  lg: 'max-w-4xl',
  xl: 'max-w-6xl',
  full: 'max-w-full mx-4',
};
</script>

<template>
  <Transition name="modal-fade" v-bind="$attrs" v-on="$attrs">
    <div
      v-if="isOpen"
      class="modal-overlay"
      @click="handleOverlayClick"
      @keydown="handleKeydown"
      tabindex="-1"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="title"
    >
      <div
        :class="[
          'modal-content',
          sizeClasses[size],
        ]"
        @click.stop
      >
        <div class="modal-header">
          <h3 class="text-lg font-semibold text-text-primary" :id="title">{{ title }}</h3>
          <button
            v-if="!hideClose"
            @click="isOpen = false"
            class="p-1 rounded-lg text-text-secondary hover:text-text-primary hover:bg-gray-100 transition-colors"
            aria-label="Close modal"
          >
            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div class="modal-body">
          <slot />
        </div>
        <div class="modal-footer">
          <slot name="footer" />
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
.modal-fade-enter-to .modal-content,
.modal-fade-leave-from .modal-content {
  transform: scale(1) translateY(0);
}
</style>