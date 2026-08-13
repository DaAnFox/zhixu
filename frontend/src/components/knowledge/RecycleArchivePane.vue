<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useKnowledgeStore } from '../../stores/knowledge'
import {
  SearchOutlined,
  CheckSquareOutlined,
  RotateLeftOutlined,
  DeleteOutlined,
  ClearOutlined,
  LeftOutlined,
  RightOutlined,
} from '@ant-design/icons-vue'

const props = defineProps<{mode: 'trash' | 'archive'}>()

const store = useKnowledgeStore()
const page = ref(1)
const pageSize = 20
const keyword = ref('')
const selected = ref<Set<string>>(new Set())
const confirmVisible = ref(false)
const confirmAction = ref<'purgeOne' | 'purgeBatch' | 'empty' | null>(null)
const pendingId = ref('')

const list = computed(() => props.mode === 'trash' ? store.trashList : store.archiveList)
const total = computed(() => props.mode === 'trash' ? store.trashTotal : store.archiveTotal)
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))
const title = computed(() => props.mode === 'trash' ? '回收站' : '已归档')

watch(() => props.mode, () => {
  page.value = 1
  keyword.value = ''
  selected.value = new Set()
  refresh()
})

watch(keyword, () => {
  page.value = 1
  refresh()
})

function refresh() {
  if (props.mode === 'trash') void store.refreshTrash(page.value, pageSize, keyword.value)
  else void store.refreshArchive(page.value, pageSize, keyword.value)
}

function toggleSelect(id: string) {
  const s = new Set(selected.value)
  if (s.has(id)) s.delete(id)
  else s.add(id)
  selected.value = s
}

function toggleSelectAll() {
  if (selected.value.size === list.value.length) selected.value = new Set()
  else selected.value = new Set(list.value.map(i => i.id))
}

function gotoPage(p: number) {
  page.value = p
  selected.value = new Set()
  refresh()
}

function restoreOne(id: string) {
  void store.restoreTrash([id])
}

function unarchiveOne(id: string) {
  void store.archiveItems([id], false)
}

function askConfirm(action: 'purgeOne' | 'purgeBatch' | 'empty') {
  confirmAction.value = action
  confirmVisible.value = true
}

function doConfirm() {
  if (confirmAction.value === 'purgeOne') {
    void store.purgeTrash([pendingId.value])
  } else if (confirmAction.value === 'purgeBatch') {
    void store.purgeTrash([...selected.value])
  } else if (confirmAction.value === 'empty') {
    void store.emptyTrash()
  }
  confirmVisible.value = false
}

function statusTime(item: any): string {
  const raw = props.mode === 'trash' ? item.deletedAt : item.archivedAt
  return (raw || '').slice(0, 10)
}
</script>

<template>
  <div class="bin-pane">
    <div class="bin-head">
      <div class="bin-title">
        <DeleteOutlined v-if="mode === 'trash'" class="bin-icon" />
        <ClearOutlined v-else class="bin-icon" />
        <span>{{ title }}</span>
        <span class="bin-count">{{ total }}</span>
      </div>
      <div class="bin-actions">
        <div class="bin-search">
          <SearchOutlined />
          <input v-model="keyword" placeholder="搜索名称..." />
        </div>
        <a-button size="small" @click="toggleSelectAll"><CheckSquareOutlined /> 全选</a-button>
        <a-button v-if="mode === 'trash' && selected.size" type="primary" size="small" @click="store.restoreTrash([...selected])">
          <RotateLeftOutlined /> 批量恢复
        </a-button>
        <a-button v-if="selected.size" danger size="small" @click="askConfirm('purgeBatch')">
          <DeleteOutlined /> 批量彻底删除
        </a-button>
        <a-button v-if="mode === 'trash'" danger size="small" @click="askConfirm('empty')">
          <ClearOutlined /> 清空回收站
        </a-button>
      </div>
    </div>

    <div class="bin-header-row">
      <span class="hdr-check"></span>
      <span>名称</span>
      <span>类型</span>
      <span>{{ mode === 'trash' ? '删除时间' : '归档时间' }}</span>
      <span>操作</span>
    </div>

    <div class="bin-list">
      <div v-for="item in list" :key="item.id" class="bin-row" :class="{selected: selected.has(item.id)}" @click="toggleSelect(item.id)">
        <input type="checkbox" :checked="selected.has(item.id)" @click.stop @change="toggleSelect(item.id)" />
        <span class="bin-name" :title="item.name">{{ item.name }}</span>
        <span class="bin-type">{{ item.type === 'category' ? '目录' : '文档' }}</span>
        <span class="bin-time">{{ statusTime(item) }}</span>
        <span class="bin-row-actions" @click.stop>
          <a-button v-if="mode === 'trash'" size="small" @click="restoreOne(item.id)">恢复</a-button>
          <a-button v-else size="small" @click="unarchiveOne(item.id)">取消归档</a-button>
          <a-button danger size="small" @click="pendingId = item.id; askConfirm('purgeOne')">彻底删除</a-button>
        </span>
      </div>
      <div v-if="list.length === 0" class="bin-empty">
        <div>{{ mode === 'trash' ? '回收站为空' : '暂无归档内容' }}</div>
      </div>
    </div>

    <div class="bin-pager">
      <span>共 {{ total }} 条</span>
      <span class="pager-btns">
        <a-button size="small" :disabled="page <= 1" @click="gotoPage(page - 1)"><LeftOutlined /></a-button>
        <span class="pager-pages">{{ page }} / {{ pageCount }}</span>
        <a-button size="small" :disabled="page >= pageCount" @click="gotoPage(page + 1)"><RightOutlined /></a-button>
      </span>
    </div>

    <a-modal v-model:open="confirmVisible" title="确认操作" wrap-class-name="zhixu-modal" @ok="doConfirm">
      <p>{{ confirmAction === 'empty' ? '确定清空回收站?此操作不可恢复。' : '确定彻底删除所选内容?此操作不可恢复。' }}</p>
    </a-modal>
  </div>
</template>

<style scoped>
.bin-pane { flex: 1; min-height: 0; display: flex; flex-direction: column; background: var(--background); }
.bin-head {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 20px;
  border-bottom: 1px solid var(--line);
  background: var(--card);
}
.bin-title { display: flex; align-items: center; gap: 8px; font-size: 15px; font-weight: 600; color: var(--ink); }
.bin-icon { color: var(--brand); }
.bin-count { font-size: 11px; color: var(--ink-2); background: var(--surface-2); border-radius: var(--radius-full); padding: 1px 7px; }
.bin-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.bin-search {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--card);
}
.bin-search input { border: none; outline: none; background: transparent; font-size: 12px; width: 150px; color: var(--ink); }
.bin-header-row {
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr) 70px 150px 190px;
  gap: 10px;
  padding: 8px 20px;
  border-bottom: 1px solid var(--line);
  background: var(--card);
  font-size: 11px;
  font-weight: 500;
  color: var(--ink-2);
}
.bin-list { flex: 1; min-height: 0; overflow-y: auto; padding: 6px 20px 12px; display: flex; flex-direction: column; gap: 2px; }
.bin-row {
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr) 70px 150px 190px;
  align-items: center;
  gap: 10px;
  padding: 8px 0;
  border-radius: var(--radius-md);
  cursor: pointer;
  font-size: 13px;
  color: var(--ink);
  transition: background 140ms ease;
}
.bin-row:hover { background: var(--surface-2); }
.bin-row.selected { background: rgba(79, 109, 247, 0.08); }
.bin-row input[type="checkbox"] { accent-color: var(--brand); }
.bin-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bin-type { font-size: 10px; color: var(--ink-2); background: var(--surface-2); border-radius: var(--radius-sm); padding: 1px 5px; justify-self: start; }
.bin-time { font-size: 11px; color: var(--ink-2); }
.bin-row-actions { display: flex; gap: 4px; opacity: 0; transition: opacity 140ms ease; }
.bin-row:hover .bin-row-actions { opacity: 1; }
.bin-empty { flex: 1; display: flex; align-items: center; justify-content: center; color: var(--ink-2); font-size: 13px; }
.bin-pager {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 20px;
  border-top: 1px solid var(--line);
  background: var(--card);
  font-size: 12px;
  color: var(--ink-2);
}
.pager-btns { display: flex; align-items: center; gap: 8px; }
.pager-pages { min-width: 44px; text-align: center; color: var(--ink); }
</style>
