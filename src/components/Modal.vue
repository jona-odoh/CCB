<script setup lang="ts">
import { ref, watch } from 'vue';

interface Props {
  modelValue: boolean;
  title: string;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
  hideClose?: boolean;
  closeOnOverlayClick?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  size: 'md',
  hideClose: false,
  closeOnOverlayClick: true,
});

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  close: [];
}>();

const isOpen = ref(props.modelValue);

watch(() => props.modelValue, (val) => {
  isOpen.value = val;
});

watch(isOpen, (val) => {
  emit('update:modelValue', val);
  if (!val) emit('close');
});

function handleOverlayClick(): void {
  if (props.closeOnOverlayClick) {
    isOpen.value = false;
  }
}

function handleKeydown(e: KeyboardEvent): void {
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
  <Transition name="modal-fade">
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