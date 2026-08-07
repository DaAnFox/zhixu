import { describe, it, expect, vi, beforeEach } from 'vitest'
import { defineComponent, h, onMounted } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

// ── 编辑器 mock 控制（vi.hoisted 保证在 vi.mock 工厂执行前初始化） ──
const editorApi = vi.hoisted(() => ({
  setContent: vi.fn(),
  focusToStart: vi.fn(),
  selectAll: vi.fn(),
  getContent: vi.fn(() => ''),
}))
const editorControl = vi.hoisted(() => ({
  /** true = 挂载即触发 @load（模拟编辑器初始化快于内容加载） */
  autoLoad: true,
  /** 手动触发 @load（模拟内容先就绪、编辑器后加载完成的时序） */
  emitLoad: (() => {}) as () => void,
}))

// 模拟 yuque-editor-core 的 YuqueRichText：仅保留 onLoad 时序与 setContent 能力
vi.mock('yuque-editor-core/vue', () => ({
  YuqueRichText: defineComponent({
    name: 'YuqueRichTextMock',
    props: { value: { type: String, default: '' } },
    emits: ['load', 'change', 'error'],
    setup(_, { emit, expose }) {
      onMounted(() => {
        if (editorControl.autoLoad) emit('load')
      })
      editorControl.emitLoad = () => emit('load')
      expose({
        setContent: (content: string, format?: string) => editorApi.setContent(content, format),
        focusToStart: () => editorApi.focusToStart(),
        selectAll: () => editorApi.selectAll(),
        getContent: () => editorApi.getContent(),
      })
      return () => h('div', { class: 'mock-editor' })
    },
  }),
}))

vi.mock('../../utils/shortcut-manager', () => ({
  registerAction: vi.fn(),
  unregisterAction: vi.fn(),
  loadEngineShortcuts: vi.fn(() => []),
}))

vi.mock('../../utils/paste-cleaner', () => ({
  cleanPaste: vi.fn(() => ({ handled: false })),
}))

vi.mock('../../components/FloatToolbar.vue', () => ({
  default: defineComponent({ name: 'FloatToolbarStub', template: '<div />' }),
}))

// API 层 mock（store 从 api 模块发起请求）
vi.mock('../../api/knowledge', () => ({
  ListKnowledgeCategories: vi.fn(),
  ListAllKnowledgeDocuments: vi.fn(),
  GetKnowledgeDocument: vi.fn(),
  CreateKnowledgeCategory: vi.fn(),
  RenameKnowledgeCategory: vi.fn(),
  DeleteKnowledgeCategory: vi.fn(),
  CreateKnowledgeDocument: vi.fn(),
  UpdateKnowledgeDocument: vi.fn(),
  DeleteKnowledgeDocument: vi.fn(),
}))

vi.mock('../../api/settings', () => ({
  GetSetting: vi.fn(),
  SetSetting: vi.fn(),
}))

import { useKnowledgeStore } from '../../stores/knowledge'
import KnowledgeBase from '../KnowledgeBase.vue'
import {
  ListKnowledgeCategories,
  ListAllKnowledgeDocuments,
  GetKnowledgeDocument,
} from '../../api/knowledge'
import { GetSetting } from '../../api/settings'

function makeCat(partial: Record<string, unknown> = {}) {
  return { id: 'cat1', name: '工作', parentId: null, sortOrder: 1, createdAt: '', updatedAt: '', ...partial }
}

function makeDoc(partial: Record<string, unknown> = {}) {
  return {
    id: 'docA',
    categoryId: 'cat1',
    title: '文档A',
    content: '',
    createdAt: '2026-08-01T10:00:00',
    updatedAt: '2026-08-01T10:00:00',
    ...partial,
  }
}

/** antd 组件桩：仅透传插槽，避免真实渲染 */
const antdStubs = {
  'a-tooltip': { template: '<div><slot /></div>' },
  'a-dropdown': { template: '<div><slot /></div>' },
  'a-menu': { template: '<div><slot /></div>' },
  'a-menu-item': { template: '<div><slot /></div>' },
  'a-button': { template: '<button><slot /></button>' },
  'a-modal': { template: '<div><slot /></div>' },
  'a-tree': { template: '<div><slot /></div>' },
}

/** 预置 store：模拟"切走前已打开文档 A"，模块切回时组件重新挂载 */
function presetOpenedDoc() {
  const store = useKnowledgeStore()
  store.$patch({
    documents: [makeDoc()],
    openTabs: [{ docId: 'docA', title: '文档A', modified: false }],
    activeTabId: 'docA',
    selectedCategoryId: 'cat1',
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  setActivePinia(createPinia())
  editorControl.autoLoad = true
  vi.mocked(ListKnowledgeCategories).mockResolvedValue([makeCat()] as never)
  // 列表接口不返回 content（与后端 ListAllKnowledgeDocuments 行为一致）
  vi.mocked(ListAllKnowledgeDocuments).mockResolvedValue([makeDoc()] as never)
  vi.mocked(GetKnowledgeDocument).mockResolvedValue(makeDoc({ content: '<p>切走前写的内容</p>' }) as never)
  vi.mocked(GetSetting).mockResolvedValue(null as never)
})

describe('知识模块：切换其他模块再切回，已打开文档内容恢复', () => {
  it('编辑器先 onLoad、文档内容后加载完成 → 内容最终注入编辑器（回归：模块切回后内容不显示）', async () => {
    vi.useFakeTimers()
    presetOpenedDoc()
    const wrapper = mount(KnowledgeBase, { global: { stubs: antdStubs } })

    // 等待 onMounted 异步链完成：settings → 文档列表 → 完整内容（content 后到）
    await flushPromises()
    // 推进注入定时器（tryInjectPending 内部 400ms setTimeout）
    await vi.advanceTimersByTimeAsync(500)

    expect(editorApi.setContent).toHaveBeenCalledWith('<p>切走前写的内容</p>', 'text/html')

    wrapper.unmount()
    vi.useRealTimers()
  })

  it('文档内容先加载完成、编辑器后 onLoad → 内容最终注入编辑器（对照回归）', async () => {
    vi.useFakeTimers()
    editorControl.autoLoad = false
    presetOpenedDoc()
    const wrapper = mount(KnowledgeBase, { global: { stubs: antdStubs } })

    // 内容先就绪（pendingContent 已设置），但编辑器 onLoad 尚未触发
    await flushPromises()
    expect(editorApi.setContent).not.toHaveBeenCalled()

    // 编辑器随后完成初始化 → onLoad → 触发注入
    editorControl.emitLoad()
    await vi.advanceTimersByTimeAsync(500)

    expect(editorApi.setContent).toHaveBeenCalledWith('<p>切走前写的内容</p>', 'text/html')

    wrapper.unmount()
    vi.useRealTimers()
  })
})
