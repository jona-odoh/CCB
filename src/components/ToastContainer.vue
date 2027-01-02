<script setup>
import { useToast } from '@/composables/useToast';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-vue-next';

const { toasts, removeToast } = useToast();

function getClasses(type) {
  switch (type) {
    case 'success':
      return 'bg-green-50 border-green-300 text-green-900';
    case 'error':
      return 'bg-red-50 border-red-300 text-red-900';
    case 'warning':
      return 'bg-amber-50 border-amber-300 text-amber-900';
    default:
      return 'bg-blue-50 border-blue-300 text-blue-900';
  }
}

function getIcon(type) {
  switch (type) {
    case 'success': return CheckCircle2;
    case 'error': return AlertCircle;
    case 'warning': return AlertTriangle;
    default: return Info;
  }
}

function getIconClass(type) {
  switch (type) {
    case 'success': return 'text-green-600';
    case 'error': return 'text-red-600';
    case 'warning': return 'text-amber-600';
    default: return 'text-blue-600';
  }
}
</script>

<template>
  <div class="fixed bottom-4 right-4 z-[100] flex flex-col gap-2 max-w-md w-full pointer-events-none no-print">
    <TransitionGroup name="toast">
      <div
        v-for="item in toasts"
        :key="item.id"
        :class="['pointer-events-auto flex items-start gap-3 px-4 py-3 rounded-xl border shadow-lg text-sm', getClasses(item.type)]"
        role="status"
      >
        <component :is="getIcon(item.type)" :class="['w-5 h-5 flex-shrink-0 mt-0.5', getIconClass(item.type)]" />
        <div class="flex-1 break-words space-y-1.5">
          <p>{{ item.message }}</p>
          <button
            v-if="item.actionLabel && item.onAction"
            type="button"
            @click="item.onAction()"
            class="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold bg-white/80 hover:bg-white border border-current/20 shadow-sm transition-colors"
          >
            {{ item.actionLabel }}
          </button>
        </div>
        <button
          @click="removeToast(item.id)"
          class="p-0.5 rounded hover:bg-black/5 flex-shrink-0"
          aria-label="Dismiss notification"
        >
          <X class="w-4 h-4" />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.toast-enter-active,
.toast-leave-active {
  transition: all 0.25s ease;
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(12px);
}
</style>
