import { ref } from 'vue';

const toasts = ref([]);
let nextId = 1;

function addToast(type, message, optionsOrDuration = 4500) {
  const id = nextId++;
  const opts = typeof optionsOrDuration === 'object' && optionsOrDuration !== null
    ? optionsOrDuration
    : { duration: optionsOrDuration };
  const duration = opts.duration !== undefined ? opts.duration : 4500;
  toasts.value.push({
    id,
    type,
    message,
    actionLabel: opts.actionLabel || '',
    onAction: opts.onAction || null,
  });
  if (duration > 0) {
    setTimeout(() => removeToast(id), duration);
  }
  return id;
}

function removeToast(id) {
  const idx = toasts.value.findIndex((t) => t.id === id);
  if (idx !== -1) toasts.value.splice(idx, 1);
}

export const toast = {
  success: (msg, opts = 4000) => addToast('success', msg, opts),
  error: (msg, opts = 6000) => addToast('error', msg, opts),
  warning: (msg, opts = 5000) => addToast('warning', msg, opts),
  info: (msg, opts = 4000) => addToast('info', msg, opts),
  remove: removeToast,
};

export function useToast() {
  return { toasts, toast, removeToast };
}
