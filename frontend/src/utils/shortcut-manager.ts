/**
 * 快捷键统一管理器：
 *  - 应用层快捷键（模块切换/窗口/编辑器操作/颜色快捷键）由本模块分发
 *  - 引擎内置快捷键：枚举清单，键位可被用户配置覆盖，命中后通过 execCommand 触发
 *  - 提供冲突检测，供设置页绑定新键位时使用
 */
import { globalShortcuts, knowledgeShortcuts } from '../config/settings-schema'
import type { ShortcutFunction } from '../config/settings-schema'
import type { useSettingsStore } from '../stores/settings'

type SettingsStore = ReturnType<typeof useSettingsStore>

/** 引擎快捷键条目（动态枚举） */
export interface EngineShortcut {
  name: string
  keys: string[] // win 格式：['ctrl','b']
  text: string
  group?: string
}

/** 引擎快捷键 name → 中文功能名（引擎 text 是快捷键组合，需要翻译） */
export const engineShortcutLabels: Record<string, string> = {
  alignmentLeft: '左对齐',
  alignmentRight: '右对齐',
  alignmentCenter: '居中',
  alignmentJustify: '两端对齐',
  bold: '加粗',
  italic: '斜体',
  underline: '下划线',
  strikethrough: '删除线',
  breakLine: '换行',
  clearFormat: '清除格式',
  code: '行内代码',
  formatPainter: '格式刷',
  paragraph: '正文',
  h1: '标题 1',
  h2: '标题 2',
  h3: '标题 3',
  h4: '标题 4',
  h5: '标题 5',
  h6: '标题 6',
  undo: '撤销',
  redo: '重做',
  indentForTab: 'Tab 缩进',
  outdentForTab: 'Tab 反缩进',
  indent: '增加缩进',
  outdent: '减少缩进',
  newLine: '换行',
  tab: '插入 Tab',
  link: '插入链接',
  unorderedList: '无序列表',
  orderedList: '有序列表',
  taskList: '任务列表',
  quote: '引用',
  save: '保存',
  selectAll: '全选',
  slash: '插入卡片',
  sup: '上标',
  sub: '下标',
  bgColor: '背景颜色',
  color: '字体颜色',
  fontsizeIncrease: '字号加大',
  fontsizeDecrease: '字号减小',
  hr: '分割线',
  lineHeightIncrease: '行距加大',
  lineHeightDecrease: '行距减小',
  openSearchPanel: '查找替换',
}

/** 引擎内置快捷键静态清单（win 键位格式），运行时枚举可覆盖刷新 */
const ENGINE_SHORTCUT_DEFS: EngineShortcut[] = [
  { name: 'bold', keys: ['ctrl', 'b'], text: '加粗', group: '文本样式' },
  { name: 'italic', keys: ['ctrl', 'i'], text: '斜体', group: '文本样式' },
  { name: 'underline', keys: ['ctrl', 'u'], text: '下划线', group: '文本样式' },
  { name: 'strikethrough', keys: ['shift', 'ctrl', 'x'], text: '删除线', group: '文本样式' },
  { name: 'clearFormat', keys: ['ctrl', '\\'], text: '清除格式', group: '文本样式' },
  { name: 'code', keys: ['ctrl', 'e'], text: '行内代码', group: '文本样式' },
  { name: 'formatPainter', keys: ['shift', 'ctrl', 's'], text: '格式刷', group: '文本样式' },
  { name: 'sup', keys: ['shift', 'ctrl', '.'], text: '上标', group: '文本样式' },
  { name: 'sub', keys: ['shift', 'ctrl', ','], text: '下标', group: '文本样式' },
  { name: 'bgColor', keys: ['alt', 'ctrl', 'h'], text: '背景颜色', group: '文本样式' },
  { name: 'color', keys: ['alt', 'ctrl', 'c'], text: '字体颜色', group: '文本样式' },
  { name: 'fontsizeIncrease', keys: ['alt', 'ctrl', '='], text: '字号加大', group: '文本样式' },
  { name: 'fontsizeDecrease', keys: ['alt', 'ctrl', '-'], text: '字号减小', group: '文本样式' },
  { name: 'paragraph', keys: ['alt', 'ctrl', '0'], text: '正文', group: '标题' },
  { name: 'h1', keys: ['alt', 'ctrl', '1'], text: '标题 1', group: '标题' },
  { name: 'h2', keys: ['alt', 'ctrl', '2'], text: '标题 2', group: '标题' },
  { name: 'h3', keys: ['alt', 'ctrl', '3'], text: '标题 3', group: '标题' },
  { name: 'h4', keys: ['alt', 'ctrl', '4'], text: '标题 4', group: '标题' },
  { name: 'h5', keys: ['alt', 'ctrl', '5'], text: '标题 5', group: '标题' },
  { name: 'h6', keys: ['alt', 'ctrl', '6'], text: '标题 6', group: '标题' },
  { name: 'alignmentLeft', keys: ['shift', 'ctrl', 'l'], text: '左对齐', group: '段落排版' },
  { name: 'alignmentRight', keys: ['shift', 'ctrl', 'r'], text: '右对齐', group: '段落排版' },
  { name: 'alignmentCenter', keys: ['shift', 'ctrl', 'c'], text: '居中', group: '段落排版' },
  { name: 'alignmentJustify', keys: ['shift', 'ctrl', 'j'], text: '两端对齐', group: '段落排版' },
  { name: 'indent', keys: ['ctrl', ']'], text: '增加缩进', group: '段落排版' },
  { name: 'outdent', keys: ['ctrl', '['], text: '减少缩进', group: '段落排版' },
  { name: 'unorderedList', keys: ['shift', 'ctrl', '8'], text: '无序列表', group: '段落排版' },
  { name: 'orderedList', keys: ['shift', 'ctrl', '7'], text: '有序列表', group: '段落排版' },
  { name: 'taskList', keys: ['alt', 'ctrl', 't'], text: '任务列表', group: '段落排版' },
  { name: 'quote', keys: ['shift', 'ctrl', 'u'], text: '引用', group: '段落排版' },
  { name: 'hr', keys: ['alt', 'ctrl', 's'], text: '分割线', group: '段落排版' },
  { name: 'lineHeightIncrease', keys: ['alt', 'ctrl', ']'], text: '行距加大', group: '段落排版' },
  { name: 'lineHeightDecrease', keys: ['alt', 'ctrl', '['], text: '行距减小', group: '段落排版' },
  { name: 'undo', keys: ['ctrl', 'z'], text: '撤销', group: '文档操作' },
  { name: 'redo', keys: ['shift', 'ctrl', 'z'], text: '重做', group: '文档操作' },
  { name: 'save', keys: ['ctrl', 's'], text: '保存', group: '文档操作' },
  { name: 'selectAll', keys: ['ctrl', 'a'], text: '全选', group: '文档操作' },
  { name: 'link', keys: ['ctrl', 'k'], text: '插入链接', group: '文档操作' },
  { name: 'slash', keys: ['ctrl', '/'], text: '插入卡片', group: '文档操作' },
  { name: 'openSearchPanel', keys: ['shift', 'ctrl', 'f'], text: '查找替换', group: '文档操作' },
]

/** 应用层动作执行器：functionId → 执行函数 */
type ActionFn = () => void

const allAppShortcuts: ShortcutFunction[] = [...globalShortcuts, ...knowledgeShortcuts]
const appActions = new Map<string, ActionFn>()

/** 当前激活模块（由 App 层注入） */
let currentModule: string | null = null
let settingsStore: SettingsStore | null = null
let getEngine: (() => any) | null = null
let engineShortcuts: EngineShortcut[] = [...ENGINE_SHORTCUT_DEFS]
let keydownBound = false

/** 初始化：注入 settings store、当前模块获取函数、引擎实例获取函数 */
export function initShortcutManager(opts: {
  settings: SettingsStore
  getModule: () => string | null
  getEngine: () => any
}) {
  settingsStore = opts.settings
  currentModule = opts.getModule()
  getEngine = opts.getEngine
  // 模块变化由 App 层调用 setCurrentModule 更新
  if (!keydownBound) {
    window.addEventListener('keydown', onKeyDown, { capture: true })
    keydownBound = true
  }
}

export function setCurrentModule(module: string | null) {
  currentModule = module
}

/** 注册应用层动作（模块/页面挂载时注册，卸载时移除） */
export function registerAction(id: string, fn: ActionFn) {
  appActions.set(id, fn)
}

export function unregisterAction(id: string) {
  appActions.delete(id)
}

/** 知识模块编辑器加载后，注入引擎快捷键清单（win 格式） */
export function loadEngineShortcuts(svc: any): EngineShortcut[] {
  engineShortcuts = []
  try {
    if (svc && typeof svc.getAllHotKeys === 'function') {
      const all = svc.getAllHotKeys()
      const entries = all && typeof all === 'object' && !Array.isArray(all) ? Object.entries(all) : []
      engineShortcuts = entries
        .map(([name, info]: [string, any]) => {
          const def = ENGINE_SHORTCUT_DEFS.find(d => d.name === name)
          return {
            name,
            keys: normalizeKeys(info?.keys || []),
            text: info?.text || name,
            group: def?.group,
          }
        })
        .filter(s => s.keys.length > 0)
    }
  } catch (e) {
    console.error('loadEngineShortcuts:', e)
  }
  return engineShortcuts
}

export function getEngineShortcuts(): EngineShortcut[] {
  return engineShortcuts
}

/** 外部注入引擎快捷键清单（知识模块加载后写入，供设置页读取/恢复） */
export function setEngineShortcuts(list: EngineShortcut[]) {
  engineShortcuts = list
}

/**
 * 引擎快捷键 name → execCommand 参数映射。
 *
 * 引擎的 execCommand 命令名与快捷键 name 不完全一致：
 * - bold/italic/underline/strikethrough/code 等：name 即命令名，直接调用
 * - h1~h6/paragraph：引擎命令是 "style"，参数是 "h1"~"h6"/"p"
 * - alignmentLeft 等：引擎命令是 "alignment"，参数是 "left" 等
 * - 其他无映射的：回退为直接用 name 作为命令名
 *
 * 参考 yuque-editor-core/dist/editor.mjs 中 YuqueEditorRef 的封装：
 *   setParagraphStyle(style) → exec("style", style)
 *   setAlignment(value)      → exec("alignment", value)
 *   setBold(value)           → exec("bold", value)
 */
const ENGINE_CMD_MAP: Record<string, { cmd: string; args?: any[] }> = {
  // 段落样式：name → execCommand("style", style)
  paragraph:      { cmd: 'style', args: ['p'] },
  h1:             { cmd: 'style', args: ['h1'] },
  h2:             { cmd: 'style', args: ['h2'] },
  h3:             { cmd: 'style', args: ['h3'] },
  h4:             { cmd: 'style', args: ['h4'] },
  h5:             { cmd: 'style', args: ['h5'] },
  h6:             { cmd: 'style', args: ['h6'] },
  // 对齐方式：name → execCommand("alignment", value)
  alignmentLeft:  { cmd: 'alignment', args: ['left'] },
  alignmentRight: { cmd: 'alignment', args: ['right'] },
  alignmentCenter:{ cmd: 'alignment', args: ['center'] },
  alignmentJustify:{ cmd: 'alignment', args: ['justify'] },
  // 以下 name 即命令名，直接调用 execCommand(name)
  bold:           { cmd: 'bold' },
  italic:         { cmd: 'italic' },
  underline:      { cmd: 'underline' },
  strikethrough:  { cmd: 'strikethrough' },
  code:           { cmd: 'code' },
  clearFormat:    { cmd: 'clearFormat' },
  color:          { cmd: 'color' },
  bgColor:        { cmd: 'bgColor' },
  fontsizeIncrease:{ cmd: 'fontsizeIncrease' },
  fontsizeDecrease:{ cmd: 'fontsizeDecrease' },
  indent:         { cmd: 'indent' },
  outdent:        { cmd: 'outdent' },
  unorderedList:  { cmd: 'unorderedList' },
  orderedList:    { cmd: 'orderedList' },
  taskList:       { cmd: 'taskList' },
  quote:          { cmd: 'quote' },
  hr:             { cmd: 'hr' },
  undo:           { cmd: 'undo' },
  redo:           { cmd: 'redo' },
  save:           { cmd: 'save' },
  selectAll:      { cmd: 'selectAll' },
  link:           { cmd: 'link' },
  slash:          { cmd: 'slash' },
  sup:            { cmd: 'sup' },
  sub:            { cmd: 'sub' },
  lineHeightIncrease: { cmd: 'lineHeightIncrease' },
  lineHeightDecrease: { cmd: 'lineHeightDecrease' },
  openSearchPanel:{ cmd: 'openSearchPanel' },
}


export function normalizeKeys(keys: string[]): string[] {
  return keys.map(k => {
    const lower = String(k).toLowerCase()
    if (lower === 'cmd' || lower === 'meta') return 'ctrl'
    if (lower === 'opt' || lower === 'alt') return 'alt'
    return lower
  })
}

/** 解析键位数组为匹配对象 */
function parseKeys(keys: string[]): { ctrl: boolean; alt: boolean; shift: boolean; key: string } {
  const modifiers = new Set(['ctrl', 'alt', 'shift'])
  return {
    ctrl: keys.includes('ctrl'),
    alt: keys.includes('alt'),
    shift: keys.includes('shift'),
    key: keys.filter(k => !modifiers.has(k)).join('+') || '',
  }
}

/** 判断事件是否匹配键位 */
function keyMatches(e: KeyboardEvent, keys: string[]): boolean {
  if (!keys.length) return false
  const p = parseKeys(keys)
  if (e.ctrlKey !== p.ctrl || e.altKey !== p.alt || e.shiftKey !== p.shift) return false
  if (!p.key) return false
  const k = e.key.toLowerCase()
  // 支持字母/符号/数字与键码（如 190）
  return k === p.key || String(e.keyCode) === p.key
}

/** 当前某功能的生效键位（用户配置优先，否则默认） */
function effectiveKeys(id: string, fallback: string[]): string[] {
  const cfg = settingsStore?.shortcuts?.[id]
  return cfg !== undefined ? cfg : fallback
}

function onKeyDown(e: KeyboardEvent) {
  // 1. 应用层快捷键
  for (const f of allAppShortcuts) {
    if (f.scope === 'module' && f.module && f.module !== currentModule) continue
    const keys = effectiveKeys(f.id, f.defaultKeys)
    if (keyMatches(e, keys)) {
      e.preventDefault()
      e.stopPropagation()
      appActions.get(f.id)?.()
      return
    }
  }

  // slash 菜单打开时，不拦截引擎快捷键，让 Enter/方向键等事件正常传播到菜单组件
  if (document.querySelector('.ne-ui-boundary-popover, .ne-slash-overlay')) {
    return
  }

  // 2. 引擎快捷键（知识模块编辑器内）：命中 → 拦截并触发引擎命令
  if (currentModule === 'knowledge' && getEngine) {
    const engine = getEngine()
    if (engine && typeof engine.execCommand === 'function') {
      for (const s of engineShortcuts) {
        // 用户若修改了该引擎快捷键，键位取配置；否则默认
        const keys = effectiveKeys(`engine.${s.name}`, s.keys)
        if (keyMatches(e, keys)) {
          e.preventDefault()
          e.stopPropagation()
          try {
            // 命令名映射：h1→execCommand("style","h1")，alignmentLeft→execCommand("alignment","left") 等
            const mapped = ENGINE_CMD_MAP[s.name]
            if (mapped) {
              engine.execCommand(mapped.cmd, ...(mapped.args || []))
            } else {
              // 未在映射表中的，回退为直接用 name 作为命令名
              engine.execCommand(s.name)
            }
          } catch (err) {
            console.error(`execCommand(${s.name}) failed:`, err)
          }
          return
        }
      }
    }
  }
}

/** 冲突检测：返回与新键位冲突的功能描述（应用层 + 引擎，排除自身） */
export function findConflicts(selfId: string, keys: string[], module: string): string[] {
  if (!keys.length) return []
  const conflicts: string[] = []
  const check = (id: string, label: string, k: string[]) => {
    if (id === selfId) return
    if (k.length && JSON.stringify(k) === JSON.stringify(keys)) {
      conflicts.push(label)
    }
  }
  for (const f of allAppShortcuts) {
    if (f.scope === 'module' && f.module !== module) continue
    check(f.id, f.label, effectiveKeys(f.id, f.defaultKeys))
  }
  for (const s of engineShortcuts) {
    check(`engine.${s.name}`, `编辑器：${s.text || s.name}`, effectiveKeys(`engine.${s.name}`, s.keys))
  }
  return conflicts
}

/** 系统保留键：禁止绑定 */
export const reservedKeys: string[] = [
  'ctrl+alt+delete',
  'alt+tab',
  'ctrl+escape',
  'alt+f4',
  'win',
]

export function isReserved(keys: string[]): boolean {
  const sig = keys.join('+')
  return reservedKeys.some(r => sig.includes(r.split('+')[0]) && r === sig)
}
