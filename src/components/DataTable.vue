<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import { Inbox, Columns3, RotateCcw } from 'lucide-vue-next';
import { useAuthStore } from '@/stores/auth';

const props = defineProps({
  columns: { type: Array, required: true },
  data: { type: Array, required: true },
  loading: { type: Boolean, default: false },
  emptyMessage: { type: String, default: 'No records found' },
  emptyIcon: { type: Object, default: null },
  sortable: { type: Boolean, default: true },
  defaultSortKey: { type: String, default: '' },
  defaultSortOrder: { type: String, default: 'asc' },
  rowKey: { type: String, default: 'id' },
  onRowClick: { type: Function, default: null },
  striped: { type: Boolean, default: true },
  hoverable: { type: Boolean, default: true },
  // Reusable Column Visibility
  tableKey: { type: String, default: '' },
  defaultVisibleKeys: { type: Array, default: null },
  lockedKeys: { type: Array, default: () => ['actions'] },
});

const emit = defineEmits(['sort', 'rowClick', 'update:visibleColumns']);

const authStore = useAuthStore();
const sortKey = ref(props.defaultSortKey || null);
const sortOrder = ref(props.defaultSortOrder || 'asc');

const showColumnMenu = ref(false);
const menuWrapperRef = ref(null);
const visibleKeySet = ref(new Set());

const storageKey = computed(() => {
  if (!props.tableKey) return '';
  const uid = authStore.user?.id || 'anon';
  return `ccb_table_cols_${uid}_${props.tableKey}`;
});

function getDefaultKeys() {
  const allKeys = props.columns.map((c) => c.key);
  const base = Array.isArray(props.defaultVisibleKeys) && props.defaultVisibleKeys.length > 0
    ? props.defaultVisibleKeys.filter((k) => allKeys.includes(k))
    : allKeys;
  const set = new Set(base);
  for (const lk of props.lockedKeys || []) {
    if (allKeys.includes(lk)) set.add(lk);
  }
  return set;
}

function loadSavedColumns() {
  const allKeys = new Set(props.columns.map((c) => c.key));
  const defaults = getDefaultKeys();
  if (!storageKey.value) {
    visibleKeySet.value = defaults;
    return;
  }
  try {
    const raw = localStorage.getItem(storageKey.value);
    if (!raw) {
      visibleKeySet.value = defaults;
      return;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      visibleKeySet.value = defaults;
      return;
    }
    const restored = new Set(parsed.filter((k) => allKeys.has(k)));
    for (const lk of props.lockedKeys || []) {
      if (allKeys.has(lk)) restored.add(lk);
    }
    visibleKeySet.value = restored.size > 0 ? restored : defaults;
  } catch {
    visibleKeySet.value = defaults;
  }
}

function persistColumns() {
  if (!storageKey.value) return;
  try {
    localStorage.setItem(storageKey.value, JSON.stringify(Array.from(visibleKeySet.value)));
  } catch {
    // ignore storage quota errors
  }
}

const visibleColumns = computed(() => {
  if (!props.tableKey) return props.columns;
  return props.columns.filter((c) => visibleKeySet.value.has(c.key));
});

watch(
  visibleColumns,
  (cols) => {
    emit('update:visibleColumns', cols);
  },
  { immediate: true }
);

watch(
  () => [props.tableKey, authStore.user?.id, props.columns.length],
  () => {
    loadSavedColumns();
  },
  { immediate: true }
);

function isLocked(key) {
  return (props.lockedKeys || []).includes(key);
}

function toggleColumn(key) {
  if (isLocked(key)) return;
  const next = new Set(visibleKeySet.value);
  if (next.has(key)) {
    next.delete(key);
  } else {
    next.add(key);
  }
  visibleKeySet.value = next;
  persistColumns();
}

function resetColumnsToDefault() {
  visibleKeySet.value = getDefaultKeys();
  if (storageKey.value) {
    try {
      localStorage.removeItem(storageKey.value);
    } catch {
      // ignore
    }
  }
}

function handleDocumentClick(e) {
  if (!showColumnMenu.value) return;
  if (menuWrapperRef.value && !menuWrapperRef.value.contains(e.target)) {
    showColumnMenu.value = false;
  }
}

onMounted(() => {
  document.addEventListener('click', handleDocumentClick);
});

onBeforeUnmount(() => {
  document.removeEventListener('click', handleDocumentClick);
});

const sortedData = computed(() => {
  if (!sortKey.value || !props.sortable) return props.data;
  return [...props.data].sort((a, b) => {
    const aVal = a[sortKey.value];
    const bVal = b[sortKey.value];
    if (aVal === null || aVal === undefined || aVal === '') return 1;
    if (bVal === null || bVal === undefined || bVal === '') return -1;
    const comparison = aVal > bVal ? 1 : aVal < bVal ? -1 : 0;
    return sortOrder.value === 'asc' ? comparison : -comparison;
  });
});

function handleSort(key) {
  if (!props.sortable) return;
  if (sortKey.value === key) {
    sortOrder.value = sortOrder.value === 'asc' ? 'desc' : 'asc';
  } else {
    sortKey.value = key;
    sortOrder.value = 'asc';
  }
  emit('sort', sortKey.value, sortOrder.value);
}

function getSortIcon(key) {
  if (sortKey.value !== key) return '↕';
  return sortOrder.value === 'asc' ? '↑' : '↓';
}

defineExpose({ visibleColumns, resetColumnsToDefault });
</script>

<template>
  <div>
    <!-- Optional Column Visibility Toolbar -->
    <div v-if="props.tableKey" class="px-4 py-2.5 border-b border-border flex items-center justify-between bg-gray-50/60 no-print">
      <div class="text-xs text-text-secondary">
        Showing <strong>{{ visibleColumns.length }}</strong> of {{ props.columns.length }} columns
      </div>
      <div ref="menuWrapperRef" class="relative">
        <button
          type="button"
          @click="showColumnMenu = !showColumnMenu"
          class="btn-secondary py-1.5 px-3 text-xs flex items-center gap-1.5"
        >
          <Columns3 class="w-3.5 h-3.5" />
          Columns
        </button>

        <div
          v-if="showColumnMenu"
          class="absolute right-0 mt-2 w-64 bg-white border border-border rounded-xl shadow-lg z-30 overflow-hidden"
        >
          <div class="px-3 py-2 border-b border-border flex items-center justify-between bg-gray-50">
            <span class="text-xs font-semibold text-text-primary">Toggle Columns</span>
            <button
              type="button"
              @click="resetColumnsToDefault"
              class="text-xs text-primary hover:underline flex items-center gap-1"
            >
              <RotateCcw class="w-3 h-3" />
              Reset to Default
            </button>
          </div>
          <div class="max-h-72 overflow-y-auto p-2 space-y-1">
            <label
              v-for="col in props.columns"
              :key="col.key"
              class="flex items-center gap-2 px-2 py-1.5 rounded text-xs"
              :class="isLocked(col.key) ? 'text-text-secondary cursor-not-allowed bg-gray-50' : 'text-text-primary hover:bg-gray-50 cursor-pointer'"
            >
              <input
                type="checkbox"
                :checked="visibleKeySet.has(col.key)"
                :disabled="isLocked(col.key)"
                @change="toggleColumn(col.key)"
                class="w-3.5 h-3.5 rounded border-border text-primary focus:ring-primary"
              />
              <span class="flex-1 truncate">{{ col.label }}</span>
              <span v-if="isLocked(col.key)" class="text-[10px] text-gray-400">Required</span>
            </label>
          </div>
          <div class="px-3 py-2 border-t border-border bg-gray-50 text-[11px] text-text-secondary leading-snug">
            Export includes all columns. Print uses visible columns.
          </div>
        </div>
      </div>
    </div>

    <div class="table-container">
      <table class="table">
        <thead>
          <tr>
            <th
              v-for="col in visibleColumns"
              :key="col.key"
              :class="[col.class, { 'cursor-pointer select-none': props.sortable && col.sortable }]"
              @click="props.sortable && col.sortable && handleSort(col.key)"
            >
              <div class="flex items-center gap-1">
                <span>{{ col.label }}</span>
                <span v-if="props.sortable && col.sortable" class="text-xs text-text-secondary">
                  {{ getSortIcon(col.key) }}
                </span>
              </div>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-if="props.loading"
            class="animate-pulse"
          >
            <td :colspan="visibleColumns.length" class="px-4 py-8 text-center text-text-secondary">
              Loading...
            </td>
          </tr>
          <tr
            v-else-if="sortedData.length === 0"
            class="hover:bg-transparent"
          >
            <td :colspan="visibleColumns.length" class="px-4 py-12 text-center">
              <div class="flex flex-col items-center gap-3 text-text-secondary">
                <component
                  v-if="props.emptyIcon"
                  :is="props.emptyIcon"
                  class="w-12 h-12 text-gray-300"
                />
                <component
                  v-else
                  :is="Inbox"
                  class="w-12 h-12 text-gray-300"
                />
                <p class="text-sm">{{ props.emptyMessage }}</p>
              </div>
            </td>
          </tr>
          <tr
            v-else
            v-for="row in sortedData"
            :key="row[props.rowKey]"
            :class="[
              props.hoverable ? 'hover:bg-gray-50' : '',
              props.striped && 'even:bg-gray-50/50',
              props.onRowClick ? 'cursor-pointer' : '',
            ]"
            @click="props.onRowClick && props.onRowClick(row)"
          >
            <td
              v-for="col in visibleColumns"
              :key="col.key"
              :class="col.class"
            >
              <slot v-if="$slots[col.key]" :name="col.key" :row="row" />
              <span v-else-if="col.render" v-html="col.render(row)" />
              <span v-else>{{ row[col.key] }}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
