import { ref } from 'vue';

const toasts = ref([]);
let nextId = 1;

function addToast(type, message, duration = 4500) {
  const id = nextId++;
  toasts.value.push({ id, type, message });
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
  success: (msg, duration = 4000) => addToast('success', msg, duration),
  error: (msg, duration = 6000) => addToast('error', msg, duration),
  warning: (msg, duration = 5000) => addToast('warning', msg, duration),
  info: (msg, duration = 4000) => addToast('info', msg, duration),
  remove: removeToast,
};

export function useToast() {
  return { toasts, toast, removeToast };
}
