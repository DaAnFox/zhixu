<script setup lang="ts">
import { ref, computed, nextTick } from 'vue'
import { useKnowledgeStore } from '../../stores/knowledge'
import { FolderOutlined, FileOutlined, DownOutlined } from '@ant-design/icons-vue'

defineOptions({name: 'KnowledgeTree'})

const props = defineProps<{
  nodes: any[]
  level: number
  dropHint?: {id: string; zone: 'before' | 'inside' | 'after'} | null
}>()

const emit = defineEmits<{
  (e: 'select-doc', doc: any): void
  (e: 'select-category', node: any): void
  (e: 'context-menu', ev: MouseEvent, node: any): void
  (e: 'commit-edit', node: any, name: string): void
  (e: 'cancel-edit', node: any): void
  (e: 'drag-start', node: any): void
  (e: 'drag-over', ev: DragEvent, node: any, zone: 'before' | 'inside' | 'after'): void
  (e: 'drag-drop', ev: DragEvent, node: any, zone: 'before' | 'inside' | 'after'): void
  (e: 'drag-end'): void
}>()

const store = useKnowledgeStore()
const editValue = ref('')
const editInputRef = ref<HTMLInputElement | null>(null)

const editingId = computed(() => store.editingId)

function isExpanded(id: string) {
  return store.state.expandedIds.has(id)
}

function isSelected(node: any) {
  return store.state.selectedId === node.id
}

function rowClass(node: any) {
  return {
    'tree-row': true,
    selected: isSelected(node),
    dragging: store.draggingId === node.id,
  }
}

function hasChildren(node: any) {
  return node.type === 'category' && ((node.children?.length || 0) > 0 || (node.docs?.length || 0) > 0)
}

function onRowClick(node: any) {
  if (store.editingId === node.id) return
  if (node.type === 'category') {
    const set = store.state.expandedIds
    if (set.has(node.id)) set.delete(node.id)
    else set.add(node.id)
    emit('select-category', node)
  } else {
    emit('select-doc', node)
  }
}

function onContextMenu(e: MouseEvent, node: any) {
  emit('context-menu', e, node)
}

function startEdit(node: any) {
  store.editingId = node.id
  editValue.value = node.type === 'category' ? node.name : node.title
  nextTick(() => {
    editInputRef.value?.focus()
    editInputRef.value?.select()
  })
}

function commitEdit(node: any) {
  emit('commit-edit', node, editValue.value.trim())
}

function onEditKeydown(e: KeyboardEvent, node: any) {
  if (e.key === 'Enter') commitEdit(node)
  else if (e.key === 'Escape') emit('cancel-edit', node)
}

function onDragStart(e: DragEvent, node: any) {
  if (store.editingId) return
  emit('drag-start', node)
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
}

function onDragOver(e: DragEvent, node: any, zone: 'before' | 'inside' | 'after') {
  e.preventDefault()
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
  emit('drag-over', e, node, zone)
}

function onDrop(e: DragEvent, node: any, zone: 'before' | 'inside' | 'after') {
  e.preventDefault()
  emit('drag-drop', e, node, zone)
}

function dropZoneOf(node: any) {
  if (!props.dropHint || props.dropHint.id !== node.id) return null
  return props.dropHint.zone
}

function highlight(name: string) {
  const kw = store.state.searchText.trim().toLowerCase()
  if (!kw) return name
  const idx = name.toLowerCase().indexOf(kw)
  if (idx < 0) return name
  const esc = (s: string) => s.replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c] as string))
  return `${esc(name.slice(0, idx))}<mark>${esc(name.slice(idx, idx + kw.length))}</mark>${esc(name.slice(idx + kw.length))}`
}
</script>

<template>
  <template v-for="node in props.nodes" :key="node.id">
    <div class="tree-row-wrap" :style="{paddingLeft: (props.level - 1) * 16 + 'px'}">
      <div v-if="dropZoneOf(node) === 'before'" class="drop-indicator before" />
      <div
        :class="rowClass(node)"
        :data-node-id="node.id"
        :tabindex="isSelected(node) ? 0 : -1"
        draggable="true"
        @click="onRowClick(node)"
        @contextmenu="onContextMenu($event, node)"
        @dragstart="onDragStart($event, node)"
        @dragover="onDragOver($event, node, 'inside')"
        @drop="onDrop($event, node, 'inside')"
        @dragend="emit('drag-end')"
      >
        <span class="chevron-placeholder" />
        <span v-if="node.type === 'category'" class="chevron" :class="{expanded: isExpanded(node.id)}">
          <DownOutlined v-if="hasChildren(node)" class="icon-xs" />
        </span>
        <FolderOutlined v-if="node.type === 'category'" class="tree-icon folder-icon" />
        <FileOutlined v-else class="tree-icon doc-icon" />
        <input
          v-if="editingId === node.id"
          ref="editInputRef"
          v-model="editValue"
          class="tree-input"
          @keydown="onEditKeydown($event, node)"
          @blur="commitEdit(node)"
          @click.stop
        />
        <span v-else class="tree-label" v-html="highlight(node.type === 'category' ? node.name : node.title)" />
      </div>
      <div v-if="dropZoneOf(node) === 'after'" class="drop-indicator after" />

      <template v-if="node.type === 'category' && isExpanded(node.id)">
        <KnowledgeTree
          v-if="node.children.length > 0"
          :nodes="node.children"
          :level="props.level + 1"
          :drop-hint="props.dropHint"
          @select-doc="doc => emit('select-doc', doc)"
          @select-category="n => emit('select-category', n)"
          @context-menu="(e, n) => emit('context-menu', e, n)"
          @commit-edit="(n, name) => emit('commit-edit', n, name)"
          @cancel-edit="n => emit('cancel-edit', n)"
          @drag-start="n => emit('drag-start', n)"
          @drag-over="(e, n, z) => emit('drag-over', e, n, z)"
          @drag-drop="(e, n, z) => emit('drag-drop', e, n, z)"
          @drag-end="emit('drag-end')"
        />
        <template v-for="doc in node.docs" :key="doc.id">
          <div class="tree-row-wrap" :style="{paddingLeft: props.level * 16 + 'px'}">
            <div
              :class="rowClass(doc)"
              :data-node-id="doc.id"
              :tabindex="isSelected(doc) ? 0 : -1"
              draggable="true"
              @click="emit('select-doc', doc)"
              @contextmenu="onContextMenu($event, doc)"
              @dragstart="onDragStart($event, doc)"
              @dragover="onDragOver($event, doc, 'inside')"
              @drop="onDrop($event, doc, 'inside')"
              @dragend="emit('drag-end')"
            >
              <span class="chevron-placeholder" />
              <FileOutlined class="tree-icon doc-icon" />
              <input
                v-if="editingId === doc.id"
                ref="editInputRef"
                v-model="editValue"
                class="tree-input"
                @keydown="onEditKeydown($event, doc)"
                @blur="commitEdit(doc)"
                @click.stop
              />
              <span v-else class="tree-label" v-html="highlight(doc.title)" />
            </div>
          </div>
        </template>
      </template>
    </div>
  </template>
</template>

<style scoped>
.tree-row-wrap { position: relative; }
.tree-row {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 8px;
  border-radius: var(--radius-md);
  cursor: pointer;
  user-select: none;
  color: var(--ink);
  transition: background 140ms ease, color 140ms ease;
}
.tree-row:hover { background: var(--surface-2); }
.tree-row.selected { background: rgba(79, 109, 247, 0.10); color: var(--brand); }
.tree-row.selected::before {
  content: "";
  position: absolute;
  left: 0;
  top: 4px;
  bottom: 4px;
  width: 3px;
  border-radius: 0 2px 2px 0;
  background: var(--brand);
}
.tree-row.dragging { opacity: 0.5; }
.chevron-placeholder { width: 14px; flex-shrink: 0; }
.chevron {
  width: 14px;
  height: 14px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--ink-2);
  transition: transform 120ms ease;
  flex-shrink: 0;
}
.chevron.expanded { transform: rotate(90deg); }
.tree-icon { font-size: 15px; flex-shrink: 0; }
.folder-icon { color: var(--ink-2); }
.doc-icon { color: var(--ink-3); }
.tree-row.selected .tree-icon { color: var(--brand); }
.tree-label {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tree-label :deep(mark) { background: rgba(79, 109, 247, 0.18); color: inherit; border-radius: 2px; padding: 0 1px; }
.tree-input {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  padding: 2px 6px;
  border: 1px solid var(--brand);
  border-radius: var(--radius-sm);
  outline: none;
  background: var(--card);
  color: var(--ink);
  box-shadow: 0 0 0 2px rgba(79, 109, 247, 0.12);
}
.drop-indicator {
  position: absolute;
  left: 0;
  right: 0;
  height: 2px;
  background: var(--brand);
  border-radius: 1px;
  pointer-events: none;
  z-index: 5;
}
.drop-indicator.before { top: -1px; }
.drop-indicator.after { bottom: -1px; }
</style>
