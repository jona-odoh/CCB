<script setup lang="ts">
import { ref, computed } from 'vue';

interface Column {
  key: string;
  label: string;
  sortable?: boolean;
  render?: (row: any) => any;
  class?: string;
}

interface Props {
  columns: Column[];
  data: any[];
  loading?: boolean;
  emptyMessage?: string;
  emptyIcon?: string;
  sortable?: boolean;
  defaultSortKey?: string;
  defaultSortOrder?: 'asc' | 'desc';
  rowKey?: string;
  onRowClick?: (row: any) => void;
  striped?: boolean;
  hoverable?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  loading: false,
  emptyMessage: 'No records found',
  emptyIcon: 'Inbox',
  sortable: true,
  rowKey: 'id',
  striped: true,
  hoverable: true,
});

const emit = defineEmits<{
  sort: [key: string, order: 'asc' | 'desc'];
  rowClick: [row: any];
}>();

const sortKey = ref<string | null>(props.defaultSortKey || null);
const sortOrder = ref<'asc' | 'desc'>(props.defaultSortOrder || 'asc');

const sortedData = computed(() => {
  if (!sortKey.value || !props.sortable) return props.data;
  return [...props.data].sort((a, b) => {
    const aVal = a[sortKey.value!];
    const bVal = b[sortKey.value!];
    if (aVal === null || aVal === undefined) return 1;
    if (bVal === null || bVal === undefined) return -1;
    const comparison = aVal > bVal ? 1 : aVal < bVal ? -1 : 0;
    return sortOrder.value === 'asc' ? comparison : -comparison;
  });
});

function handleSort(key: string): void {
  if (!props.sortable) return;
  if (sortKey.value === key) {
    sortOrder.value = sortOrder.value === 'asc' ? 'desc' : 'asc';
  } else {
    sortKey.value = key;
    sortOrder.value = 'asc';
  }
  emit('sort', sortKey.value, sortOrder.value);
}

function getSortIcon(key: string): string {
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
              <component :is="props.emptyIcon" class="w-12 h-12 text-gray-300" />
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
            <component
              v-if="col.render"
              :is="col.render(row)"
            />
            <span v-else>{{ row[col.key] }}</span>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>