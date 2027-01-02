<script setup>
import { ref, computed } from 'vue';
import { Inbox } from 'lucide-vue-next';

// Type definitions as JSDoc comments
/**
 * @typedef {Object} Column
 * @property {string} key
 * @property {string} label
 * @property {boolean} [sortable]
 * @property {Function} [render]
 * @property {string} [class]
 */
/**
 * @typedef {Object} Props
 * @property {Column[]} columns
 * @property {any[]} data
 * @property {boolean} [loading]
 * @property {string} [emptyMessage]
 * @property {Component} [emptyIcon]
 * @property {boolean} [sortable]
 * @property {string} [defaultSortKey]
 * @property {'asc'|'desc'} [defaultSortOrder]
 * @property {string} [rowKey]
 * @property {Function} [onRowClick]
 * @property {boolean} [striped]
 * @property {boolean} [hoverable]
 */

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
});

const emit = defineEmits(['sort', 'rowClick']);

const sortKey = ref(null);
const sortOrder = ref('asc');

const sortedData = computed(() => {
  if (!sortKey.value || !props.sortable) return props.data;
  return [...props.data].sort((a, b) => {
    const aVal = a[sortKey.value];
    const bVal = b[sortKey.value];
    if (aVal === null || aVal === undefined) return 1;
    if (bVal === null || bVal === undefined) return -1;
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
</script>

<template>
  <div class="table-container">
    <table class="table">
      <thead>
        <tr>
          <th
            v-for="col in columns"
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
          <td :colspan="columns.length" class="px-4 py-8 text-center text-text-secondary">
            Loading...
          </td>
        </tr>
        <tr
          v-else-if="sortedData.length === 0"
          class="hover:bg-transparent"
        >
          <td :colspan="columns.length" class="px-4 py-12 text-center">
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
            v-for="col in columns"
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
</template>