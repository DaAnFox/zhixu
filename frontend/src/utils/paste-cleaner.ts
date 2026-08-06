/**
 * 粘贴内容清理工具
 *
 * 设计目标：
 * 1. 图片粘贴放行 —— 微信截图、本地图片等场景，编辑器原生处理，不走格式清理。
 * 2. HTML 粘贴 —— 白名单清理，移除 style/class/font/span/script 等，保留语义标签。
 * 3. Markdown 识别 —— 检测到块级标记（标题/列表/引用/围栏代码块/分割线等）时按 markdown 解析为 HTML。
 * 4. 纯文本 —— 转义 HTML，按行转 p 标签。
 *
 * 返回 handled=false 表示不应拦截（交还编辑器原生处理），例如图片粘贴。
 */
import { marked } from 'marked'

marked.setOptions({
  gfm: true,        // GFM：表格、删除线、任务列表
  breaks: false,    // 单换行不转 <br>（保持段落语义）
})

/** HTML 白名单：仅保留语义标签，丢弃所有内联样式与脚本 */
const ALLOWED_TAGS = new Set([
  'P', 'BR', 'HR',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'STRONG', 'B', 'EM', 'I', 'U', 'S', 'DEL', 'STRIKE',
  'A', 'CODE', 'PRE', 'BLOCKQUOTE',
  'UL', 'OL', 'LI', 'INPUT',
  'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD',
  'IMG',
])

/** 允许保留的属性（其余属性一律移除） */
const ALLOWED_ATTRS: Record<string, Set<string>> = {
  A: new Set(['href']),
  IMG: new Set(['src', 'alt']),
  INPUT: new Set(['type', 'checked', 'disabled']),
  CODE: new Set([]),
  PRE: new Set([]),
}

/** 行内元素：父级被移除时，其内容保留并提升到父级的父级 */
const INLINE_TAGS = new Set([
  'STRONG', 'B', 'EM', 'I', 'U', 'S', 'DEL', 'STRIKE', 'A', 'CODE', 'SPAN',
])

/**
 * 递归清理 DOM 节点：移除白名单外的标签、所有内联样式与非法属性。
 * 返回的 HTML 字符串可直接交给编辑器 insertAtSelection。
 */
function sanitizeHtml(root: Node): string {
  // 用 TreeWalker 遍历所有元素节点，逆序处理避免删除影响迭代
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT)
  const elements: Element[] = []
  while (walker.nextNode()) elements.push(walker.currentNode as Element)
  // 逆序：先处理深层子节点，再处理父节点
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i]
    const tag = el.tagName
    if (!ALLOWED_TAGS.has(tag)) {
      // 非白名单标签：行内元素保留内容提升，块级元素（script/style/meta 等）整体丢弃
      if (INLINE_TAGS.has(tag) || tag === 'SPAN') {
        // 保留内部文本与子节点，提升到父级
        const parent = el.parentNode
        if (parent) {
          while (el.firstChild) parent.insertBefore(el.firstChild, el)
          parent.removeChild(el)
        }
      } else {
        // script/style/meta/link 等整体移除
        el.parentNode?.removeChild(el)
      }
      continue
    }
    // 白名单标签：清理属性
    const allowed = ALLOWED_ATTRS[tag] || new Set<string>()
    const attrs = Array.from(el.attributes)
    for (const attr of attrs) {
      if (!allowed.has(attr.name.toLowerCase())) {
        el.removeAttribute(attr.name)
      }
    }
    // INPUT 仅保留 checkbox 形态（任务列表）
    if (tag === 'INPUT') {
      const t = (el as HTMLInputElement).type
      if (t !== 'checkbox') {
        el.parentNode?.removeChild(el)
        continue
      }
      ;(el as HTMLInputElement).disabled = true
    }
    // A 标签：仅保留 http/https/mailto 链接
    if (tag === 'A') {
      const href = (el as HTMLAnchorElement).getAttribute('href') || ''
      if (!/^(https?:|mailto:)/i.test(href)) {
        el.removeAttribute('href')
      }
    }
    // IMG：仅保留 http/https/data 链接（防止 javascript: 等危险源）
    if (tag === 'IMG') {
      const src = (el as HTMLImageElement).getAttribute('src') || ''
      if (!/^(https?:|data:image\/)/i.test(src)) {
        el.parentNode?.removeChild(el)
        continue
      }
    }
  }
  return (root as HTMLElement).innerHTML
}

/**
 * 检测纯文本是否为 Markdown。
 * 严格模式：至少 2 个块级标记，或 1 个围栏代码块标记才按 markdown 处理，
 * 避免把普通文本里的单个 * # - 误判为 markdown。
 */
function looksLikeMarkdown(text: string): boolean {
  const lines = text.split(/\r?\n/)
  let blockHits = 0
  let hasFence = false
  for (const raw of lines) {
    const line = raw.trimEnd()
    // ``` 围栏代码块（强信号，1 个即够）
    if (/^```/.test(line.trim())) { hasFence = true; break }
    // ATX 标题：# ~ ######
    if (/^#{1,6}\s+\S/.test(line)) { blockHits++; continue }
    // 围栏分割线：---、***、___（独立成行）
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) { blockHits++; continue }
    // 块引用：> ...
    if (/^>\s?\S/.test(line)) { blockHits++; continue }
    // 无序列表：- /* /+ 开头后跟空格
    if (/^[-*+]\s+\S/.test(line)) { blockHits++; continue }
    // 有序列表：1. / 1) 开头
    if (/^\d+[.)]\s+\S/.test(line)) { blockHits++; continue }
  }
  return hasFence || blockHits >= 2
}

/** 转义 HTML 特殊字符，防止纯文本被当成 HTML 解析 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** 纯文本转 HTML：空行分段，保留单换行 */
function textToHtml(text: string): string {
  const paragraphs = text.split(/\n{2,}/).map(p => p.trim()).filter(Boolean)
  if (paragraphs.length === 0) return ''
  return paragraphs.map(p => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('')
}

export interface PasteCleanResult {
  /** 是否应拦截默认粘贴行为（true=已处理，false=交还编辑器原生处理） */
  handled: boolean
  /** 清理后的 HTML（handled=true 时有效） */
  html: string
}

/**
 * 处理粘贴事件：图片放行，HTML/Markdown/纯文本按规则清理。
 *
 * @param e 原生 paste 事件
 * @returns 处理结果：handled=false 时调用方不应 preventDefault
 */
export function cleanPaste(e: ClipboardEvent): PasteCleanResult {
  const cd = e.clipboardData
  if (!cd) return { handled: false, html: '' }

  // ── 图片放行：剪贴板含图片项时交还编辑器原生处理（微信截图、本地图片等） ──
  for (const item of Array.from(cd.items)) {
    if (item.type.startsWith('image/')) {
      return { handled: false, html: '' }
    }
  }

  const html = cd.getData('text/html')
  const text = cd.getData('text/plain')

  // ── Markdown 优先级最高：纯文本含明显 markdown 块级标记时按 markdown 解析 ──
  if (text && looksLikeMarkdown(text)) {
    // marked.parse 同步返回 string（marked v14 默认同步）
    const mdHtml = marked.parse(text, { async: false }) as string
    // markdown 解析出的 HTML 仍需白名单清理（marked 可能产出 class 等）
    const tmp = document.createElement('div')
    tmp.innerHTML = mdHtml
    return { handled: true, html: sanitizeHtml(tmp) }
  }

  // ── HTML 粘贴：白名单清理 ──
  if (html && html.trim()) {
    const tmp = document.createElement('div')
    tmp.innerHTML = html
    return { handled: true, html: sanitizeHtml(tmp) }
  }

  // ── 纯文本：转义 + 分段 ──
  if (text) {
    return { handled: true, html: textToHtml(text) }
  }

  // 既无文本也无图片：交还原生
  return { handled: false, html: '' }
}
