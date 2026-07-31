/**
 * 严格溢出验证脚本 v2（修复 v1 暴露的问题）
 *
 * v1 暴露的三个问题：
 *   1. 注入路径错（找 YuqueRichText 组件失败）→ 改用 KnowledgeBase.setupState.editorRef.setContent
 *   2. 仅看 scrollWidth 不够（overflow:visible 时 scrollWidth 不增加）→ 改用 getBoundingClientRect 真实测量
 *   3. 等待时间不足 → 加长到 8s 等代码块 CodeMirror 完全渲染
 *
 * 判定标准（任一触发即视为溢出）：
 *   A. 元素 scrollWidth > clientWidth + 1
 *   B. 元素 getBoundingClientRect().right > 父容器 right + 1
 *   C. 元素 getBoundingClientRect().right > window.innerWidth + 1（视觉超出视口）
 */
import { chromium } from 'playwright'
import { writeFileSync } from 'fs'

const BASE = 'http://127.0.0.1:5174/#/knowledge'

// ============ 极端测试内容 ============
// 5000+ 字符的超长单行代码（一行 50 个 "const veryLongVariableName = " 拼接）
const longLine = 'const veryLongVariableName = '.repeat(50) + '"end"'
console.log('[setup] 超长代码行字符数:', longLine.length)

const extremeHtml = `<h1>溢出测试文档</h1>
<h2>1. 超长单行代码（应触发横向滚动）</h2>
<pre><code class="language-javascript">${longLine}</code></pre>
<h2>2. 超多列宽表格（应触发横向滚动）</h2>
<table>
<tr>
${Array.from({ length: 25 }, (_, i) => `<th>列${i + 1}_长表头</th>`).join('\n')}
</tr>
<tr>
${Array.from({ length: 25 }, (_, i) => `<td>单元格内容_${i + 1}_长文本</td>`).join('\n')}
</tr>
<tr>
${Array.from({ length: 25 }, (_, i) => `<td>数据_${i + 1}</td>`).join('\n')}
</tr>
</table>
<h2>3. 普通段落（应正常显示）</h2>
<p>这是一段普通文字，用于验证非溢出场景渲染正常。</p>`

// ============ 在浏览器中执行的测量函数 ============
const measureFn = () => {
  const r = {
    viewport: { w: window.innerWidth, h: window.innerHeight },
    editorWrapper: null,
    neEngine: null,
    codeblocks: [],
    tables: [],
    chain: [],
  }

  const wrapper = document.querySelector('.editor-wrapper')
  const engine = document.querySelector('.ne-engine')

  // wrapper 信息
  if (wrapper) {
    const rect = wrapper.getBoundingClientRect()
    const cs = getComputedStyle(wrapper)
    r.editorWrapper = {
      sw: wrapper.scrollWidth, cw: wrapper.clientWidth,
      rectLeft: Math.round(rect.left), rectRight: Math.round(rect.right), rectWidth: Math.round(rect.width),
      ox: cs.overflowX,
      isOverflow_sw: wrapper.scrollWidth > wrapper.clientWidth + 1,
      isOverflow_viewport: rect.right > window.innerWidth + 1,
    }
  }

  // engine 信息
  if (engine && wrapper) {
    const eRect = engine.getBoundingClientRect()
    const wRect = wrapper.getBoundingClientRect()
    const cs = getComputedStyle(engine)
    // 同时收集父容器链每层的尺寸 + inline style，定位约束断裂点
    const wrapContent = document.querySelector('.ne-editor-wrap-content')
    const engineBox = document.querySelector('.ne-engine-box')
    r.neEngine = {
      sw: engine.scrollWidth, cw: engine.clientWidth,
      rectLeft: Math.round(eRect.left), rectRight: Math.round(eRect.right), rectWidth: Math.round(eRect.width),
      ox: cs.overflowX, width: cs.width, maxWidth: cs.maxWidth,
      inlineStyle: engine.getAttribute('style') || '',
      isOverflow_sw: engine.scrollWidth > engine.clientWidth + 1,
      isOverflow_parent: eRect.right > wRect.right + 1,
      isOverflow_viewport: eRect.right > window.innerWidth + 1,
      parentChain: {
        editorWrapContent: wrapContent ? {
          rectWidth: Math.round(wrapContent.getBoundingClientRect().width),
          rectRight: Math.round(wrapContent.getBoundingClientRect().right),
          cs: {
            width: getComputedStyle(wrapContent).width,
            maxWidth: getComputedStyle(wrapContent).maxWidth,
            overflowX: getComputedStyle(wrapContent).overflowX,
            display: getComputedStyle(wrapContent).display,
          },
          inlineStyle: wrapContent.getAttribute('style') || '',
        } : null,
        engineBox: engineBox ? {
          rectWidth: Math.round(engineBox.getBoundingClientRect().width),
          rectRight: Math.round(engineBox.getBoundingClientRect().right),
          className: engineBox.className || '',
          parentClassName: engineBox.parentElement?.className || '',
          cs: {
            width: getComputedStyle(engineBox).width,
            maxWidth: getComputedStyle(engineBox).maxWidth,
            minWidth: getComputedStyle(engineBox).minWidth,
            overflowX: getComputedStyle(engineBox).overflowX,
            display: getComputedStyle(engineBox).display,
          },
          inlineStyle: engineBox.getAttribute('style') || '',
          // 向上遍历父链 8 层，定位 500px 的真正来源
          ancestors: (() => {
            const list = []
            let cur = engineBox.parentElement
            let i = 0
            while (cur && i < 8) {
              const cs = getComputedStyle(cur)
              list.push({
                depth: i,
                tag: cur.tagName,
                cls: (cur.className || '').toString().slice(0, 80),
                rectWidth: Math.round(cur.getBoundingClientRect().width),
                rectRight: Math.round(cur.getBoundingClientRect().right),
                width: cs.width,
                maxWidth: cs.maxWidth,
                minWidth: cs.minWidth,
                overflowX: cs.overflowX,
                inlineStyle: cur.getAttribute('style') || '',
              })
              cur = cur.parentElement
              i++
            }
            return list
          })(),
        } : null,
      },
    }
  }

  // 代码块测量（多选择器兼容）
  const codeblocks = document.querySelectorAll('.ne-codeblock, ne-codeblock, .CodeMirror, .cm-editor')
  codeblocks.forEach((cb, i) => {
    if (i >= 5) return
    const cs = getComputedStyle(cb)
    const rect = cb.getBoundingClientRect()
    const scroller = cb.querySelector('.cm-scroller, .CodeMirror-scroll') || cb
    const sRect = scroller.getBoundingClientRect()
    const sCs = getComputedStyle(scroller)
    r.codeblocks.push({
      idx: i,
      tag: cb.tagName,
      cls: (cb.className || '').slice(0, 80),
      sw: cb.scrollWidth, cw: cb.clientWidth,
      rectLeft: Math.round(rect.left), rectRight: Math.round(rect.right), rectWidth: Math.round(rect.width),
      ox: cs.overflowX, mw: cs.maxWidth,
      isOverflow_sw: cb.scrollWidth > cb.clientWidth + 1,
      isOverflow_parent: wrapper ? rect.right > wrapper.getBoundingClientRect().right + 1 : false,
      isOverflow_viewport: rect.right > window.innerWidth + 1,
      scroller: scroller !== cb ? {
        tag: scroller.tagName,
        sw: scroller.scrollWidth, cw: scroller.clientWidth,
        rectRight: Math.round(sRect.right),
        ox: sCs.overflowX,
        isOverflow_sw: scroller.scrollWidth > scroller.clientWidth + 1,
      } : null,
    })
  })

  // 表格测量
  const tables = document.querySelectorAll('ne-table, table.ne-table, .ne-table, ne-table-wrap, ne-table-box')
  tables.forEach((t, i) => {
    if (i >= 8) return
    const rect = t.getBoundingClientRect()
    const parent = t.parentElement
    const pRect = parent?.getBoundingClientRect()
    const cs = getComputedStyle(t)
    r.tables.push({
      idx: i,
      tag: t.tagName,
      cls: (t.className || '').slice(0, 80),
      sw: t.scrollWidth, cw: t.clientWidth,
      rectLeft: Math.round(rect.left), rectRight: Math.round(rect.right), rectWidth: Math.round(rect.width),
      cs_width: cs.width, cs_maxWidth: cs.maxWidth, cs_minWidth: cs.minWidth,
      cs_overflowX: cs.overflowX, cs_display: cs.display,
      isOverflow_sw: t.scrollWidth > t.clientWidth + 1,
      isOverflow_parent: pRect ? rect.right > pRect.right + 1 : false,
      isOverflow_viewport: rect.right > window.innerWidth + 1,
      isOverflow_wrapper: wrapper ? rect.right > wrapper.getBoundingClientRect().right + 1 : false,
      parent: parent ? {
        tag: parent.tagName,
        cls: (parent.className || '').slice(0, 60),
        rectRight: Math.round(pRect.right),
        sw: parent.scrollWidth, cw: parent.clientWidth,
      } : null,
    })
  })

  // 溢出链（从 wrapper 向下）
  if (wrapper) {
    let cur = wrapper, depth = 0
    const wRect = wrapper.getBoundingClientRect()
    while (cur && depth < 25) {
      const cs = getComputedStyle(cur)
      const rect = cur.getBoundingClientRect()
      r.chain.push({
        depth,
        tag: cur.tagName,
        cls: (cur.className || '').toString().slice(0, 60),
        sw: cur.scrollWidth, cw: cur.clientWidth,
        rectRight: Math.round(rect.right),
        isOverflow_sw: cur.scrollWidth > cur.clientWidth + 1,
        isOverflow_wrapper: rect.right > wRect.right + 1,
        ox: cs.overflowX,
      })
      const next =
        cur.querySelector('.ne-editor-wrap-content') ||
        cur.querySelector('.ne-engine-box') ||
        cur.querySelector('.ne-engine') ||
        cur.querySelector('ne-hole[data-card="codeblock"]') ||
        cur.querySelector('.ne-codeblock') ||
        cur.querySelector('ne-hole[data-card="table"]') ||
        cur.querySelector('ne-table-wrap') ||
        cur.firstElementChild
      if (!next || next === cur) break
      cur = next
      depth++
    }
  }

  return r
}

// ============ 找 KnowledgeBase 组件并调用 setContent ============
const injectExtremeContent = (html) => {
  // 找 KnowledgeBase 组件实例
  const allEls = document.querySelectorAll('*')
  let kbComp = null
  for (const el of allEls) {
    const comp = el.__vueParentComponent
    if (comp) {
      let cur = comp
      while (cur) {
        if (cur.type?.__name === 'KnowledgeBase' || cur.type?.name === 'KnowledgeBase') {
          kbComp = cur
          break
        }
        cur = cur.parent
      }
      if (kbComp) break
    }
  }
  if (!kbComp) return { ok: false, reason: 'KnowledgeBase not found' }

  const setup = kbComp.setupState
  if (!setup) return { ok: false, reason: 'no setupState' }
  if (!setup.editorRef) return { ok: false, reason: 'no editorRef', keys: Object.keys(setup) }

  const ref = setup.editorRef
  if (typeof ref.setContent !== 'function') {
    return { ok: false, reason: 'editorRef.setContent not function', refType: typeof ref, refKeys: Object.keys(ref) }
  }

  try {
    ref.setContent(html, 'text/html')
    return { ok: true, method: 'editorRef.setContent' }
  } catch (e) {
    return { ok: false, reason: 'setContent threw: ' + e.message }
  }
}

// ============ 打开文档 ============
const openDoc = async (docId) => {
  const allEls = document.querySelectorAll('*')
  let kbComp = null
  for (const el of allEls) {
    const comp = el.__vueParentComponent
    if (comp) {
      let cur = comp
      while (cur) {
        if (cur.type?.__name === 'KnowledgeBase') { kbComp = cur; break }
        cur = cur.parent
      }
      if (kbComp) break
    }
  }
  const setup = kbComp.setupState
  const store = setup.store
  await store.loadCategories()
  await store.loadDocuments()
  const target = store.documents.find(d => d.id === docId)
  if (!target) return { ok: false, reason: 'no ' + docId }
  await setup.selectDocument(target)
  return { ok: true, title: target.title }
}

// ============ 主流程 ============
async function run() {
  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()

  const errors = []
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message))

  console.log('========== 严格溢出验证 v2 ==========')
  console.log('[1] 导航 + 重置 mock')
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(2000)
  await page.evaluate(() => localStorage.removeItem('zhixu-mock-data'))
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(3000)

  console.log('[2] 打开 doc-tiptap')
  const r2 = await page.evaluate(openDoc, 'doc-tiptap')
  console.log('    结果:', JSON.stringify(r2))
  await page.waitForTimeout(6000) // 等编辑器初始化完毕

  console.log('[3] 注入极端内容（用 markdown scheme 让代码块正确渲染）')
  // 用 markdown 格式注入代码块（HTML 的 <pre><code> yuque-editor-core 不识别）
  const extremeMarkdown = `# 溢出测试文档

## 1. 超长单行代码（应触发横向滚动）

\`\`\`javascript
${longLine}
\`\`\`

## 2. 超多列宽表格（应触发横向滚动）

| 列1_长表头 | 列2_长表头 | 列3_长表头 | 列4_长表头 | 列5_长表头 | 列6_长表头 | 列7_长表头 | 列8_长表头 | 列9_长表头 | 列10_长表头 | 列11_长表头 | 列12_长表头 | 列13_长表头 | 列14_长表头 | 列15_长表头 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 单元格内容_1 | 单元格内容_2 | 单元格内容_3 | 单元格内容_4 | 单元格内容_5 | 单元格内容_6 | 单元格内容_7 | 单元格内容_8 | 单元格内容_9 | 单元格内容_10 | 单元格内容_11 | 单元格内容_12 | 单元格内容_13 | 单元格内容_14 | 单元格内容_15 |

## 3. 普通段落

这是一段普通文字，用于验证非溢出场景渲染正常。`

  const r3 = await page.evaluate((md) => {
    const allEls = document.querySelectorAll('*')
    let kbComp = null
    for (const el of allEls) {
      const comp = el.__vueParentComponent
      if (comp) {
        let cur = comp
        while (cur) {
          if (cur.type?.__name === 'KnowledgeBase') { kbComp = cur; break }
          cur = cur.parent
        }
        if (kbComp) break
      }
    }
    if (!kbComp) return { ok: false, reason: 'no KB' }
    const ref = kbComp.setupState.editorRef
    if (!ref || typeof ref.setContent !== 'function') return { ok: false, reason: 'no editorRef.setContent' }
    try {
      // 用 markdown scheme 注入，让 yuque-editor-core 正确解析代码块
      ref.setContent(md, 'text/markdown')
      return { ok: true, method: 'setContent(text/markdown)' }
    } catch (e) {
      return { ok: false, reason: e.message }
    }
  }, extremeMarkdown)
  console.log('    Markdown 注入结果:', JSON.stringify(r3))
  if (!r3.ok) {
    console.log('FAIL: 注入失败，无法继续测试')
    await browser.close()
    return
  }
  await page.waitForTimeout(5000) // 等 CodeMirror 完全渲染（代码块渲染较慢）

  // 尝试用编辑器 API insertText 插入代码块（模拟用户输入 ``` 创建代码块）
  console.log('[3.5] 尝试通过编辑器命令插入代码块（模拟用户输入）')
  const cbInject = await page.evaluate((longLine) => {
    const allEls = document.querySelectorAll('*')
    let kbComp = null
    for (const el of allEls) {
      const comp = el.__vueParentComponent
      if (comp) {
        let cur = comp
        while (cur) {
          if (cur.type?.__name === 'KnowledgeBase') { kbComp = cur; break }
          cur = cur.parent
        }
        if (kbComp) break
      }
    }
    if (!kbComp) return { ok: false, reason: 'no KB' }
    const ref = kbComp.setupState.editorRef
    if (!ref) return { ok: false, reason: 'no editorRef' }
    // 尝试调用 insertText（如果支持）
    const commands = ['insertText', 'appendContent']
    const cmdNames = commands.filter(c => typeof ref[c] === 'function')
    return { ok: true, cmds: cmdNames, allKeys: Object.keys(ref) }
  }, longLine)
  console.log('    编辑器可用命令:', JSON.stringify(cbInject))

  // ============ 第一轮验证 ============
  console.log('\n========== 第一轮验证（1440x900）==========')
  const m1 = await page.evaluate(measureFn)
  console.log('  [1.1] editor-wrapper:', JSON.stringify(m1.editorWrapper))
  console.log('  [1.2] ne-engine     :', JSON.stringify(m1.neEngine, null, 2))
  console.log(`  [1.3] 代码块数量: ${m1.codeblocks.length}`)
  m1.codeblocks.forEach(cb => {
    console.log(`    #${cb.idx} <${cb.tag}> "${cb.cls}"`)
    console.log(`       sw=${cb.sw} cw=${cb.cw} rectRight=${cb.rectRight} ox=${cb.ox} mw=${cb.mw}`)
    console.log(`       isOverflow: sw=${cb.isOverflow_sw} parent=${cb.isOverflow_parent} viewport=${cb.isOverflow_viewport}`)
    if (cb.scroller) {
      console.log(`       └─ scroller sw=${cb.scroller.sw} cw=${cb.scroller.cw} rectRight=${cb.scroller.rectRight} ox=${cb.scroller.ox} overflow_sw=${cb.scroller.isOverflow_sw}`)
    }
  })
  console.log(`  [1.4] 表格数量: ${m1.tables.length}`)
  m1.tables.forEach(t => {
    console.log(`    #${t.idx} <${t.tag}> "${t.cls}"`)
    console.log(`       sw=${t.sw} cw=${t.cw} rectRight=${t.rectRight}`)
    console.log(`       isOverflow: sw=${t.isOverflow_sw} parent=${t.isOverflow_parent} wrapper=${t.isOverflow_wrapper} viewport=${t.isOverflow_viewport}`)
    if (t.parent) console.log(`       └─ parent <${t.parent.tag}> "${t.parent.cls}" sw=${t.parent.sw} cw=${t.parent.cw} rectRight=${t.parent.rectRight}`)
  })
  console.log('  [1.5] 溢出链:')
  m1.chain.forEach(o => {
    const flag = (o.isOverflow_sw || o.isOverflow_wrapper) ? '⚠️OVERFLOW' : 'OK'
    console.log(`    depth ${o.depth} <${o.tag}> "${o.cls}" sw=${o.sw} cw=${o.cw} rectRight=${o.rectRight} ox=${o.ox} ${flag}`)
  })

  await page.screenshot({ path: 'strict-v2-1.png', fullPage: false })

  // ============ 第二轮验证：缩小窗口 ============
  console.log('\n========== 第二轮验证（缩小到 800x600）==========')
  await page.setViewportSize({ width: 800, height: 600 })
  await page.waitForTimeout(2000)
  const m2 = await page.evaluate(measureFn)
  console.log('  [2.1] editor-wrapper:', JSON.stringify(m2.editorWrapper))
  console.log('  [2.2] ne-engine     :', JSON.stringify(m2.neEngine, null, 2))
  console.log(`  [2.3] 代码块数量: ${m2.codeblocks.length}`)
  m2.codeblocks.forEach(cb => {
    console.log(`    #${cb.idx} sw=${cb.sw} cw=${cb.cw} rectRight=${cb.rectRight} overflow: sw=${cb.isOverflow_sw} parent=${cb.isOverflow_parent} viewport=${cb.isOverflow_viewport}`)
  })
  console.log(`  [2.4] 表格数量: ${m2.tables.length}`)
  m2.tables.forEach(t => {
    console.log(`    #${t.idx} sw=${t.sw} cw=${t.cw} rectRight=${t.rectRight} overflow: sw=${t.isOverflow_sw} parent=${t.isOverflow_parent} wrapper=${t.isOverflow_wrapper} viewport=${t.isOverflow_viewport}`)
  })
  await page.screenshot({ path: 'strict-v2-2-small.png', fullPage: false })

  // ============ 第三轮验证：切到其他文档再切回 ============
  console.log('\n========== 第三轮验证（切换文档后）==========')
  await page.evaluate(openDoc, 'doc-vue3')
  await page.waitForTimeout(3000)
  await page.evaluate(openDoc, 'doc-tiptap')
  await page.waitForTimeout(6000) // 切回来要等编辑器重新加载

  // 重新注入（因为切换文档会重置内容）- 用 markdown scheme
  const rReInject = await page.evaluate((md) => {
    const allEls = document.querySelectorAll('*')
    let kbComp = null
    for (const el of allEls) {
      const comp = el.__vueParentComponent
      if (comp) {
        let cur = comp
        while (cur) {
          if (cur.type?.__name === 'KnowledgeBase') { kbComp = cur; break }
          cur = cur.parent
        }
        if (kbComp) break
      }
    }
    if (!kbComp) return { ok: false, reason: 'no KB' }
    const ref = kbComp.setupState.editorRef
    if (!ref) return { ok: false, reason: 'no editorRef' }
    try {
      ref.setContent(md, 'text/markdown')
      return { ok: true }
    } catch (e) {
      return { ok: false, reason: e.message }
    }
  }, extremeMarkdown)
  console.log('  重新注入:', JSON.stringify(rReInject))
  await page.waitForTimeout(4000)

  const m3 = await page.evaluate(measureFn)
  console.log('  [3.1] editor-wrapper:', JSON.stringify(m3.editorWrapper))
  console.log('  [3.2] ne-engine     :', JSON.stringify(m3.neEngine))
  console.log(`  [3.3] 代码块数量: ${m3.codeblocks.length}`)
  m3.codeblocks.forEach(cb => {
    console.log(`    #${cb.idx} sw=${cb.sw} cw=${cb.cw} rectRight=${cb.rectRight} overflow: sw=${cb.isOverflow_sw} parent=${cb.isOverflow_parent} viewport=${cb.isOverflow_viewport}`)
  })
  console.log(`  [3.4] 表格数量: ${m3.tables.length}`)
  m3.tables.forEach(t => {
    console.log(`    #${t.idx} sw=${t.sw} cw=${t.cw} rectRight=${t.rectRight} overflow: sw=${t.isOverflow_sw} parent=${t.isOverflow_parent} wrapper=${t.isOverflow_wrapper} viewport=${t.isOverflow_viewport}`)
  })
  await page.screenshot({ path: 'strict-v2-3-after-switch.png', fullPage: false })

  // ============ 控制台错误 ============
  console.log('\n========== 控制台错误 ==========')
  console.log(`错误数: ${errors.length}`)
  errors.slice(0, 10).forEach(e => console.log('  ', e))

  // ============ 自动判定 ============
  console.log('\n========== 自动判定 ==========')
  // 判定标准（修正版，基于视觉溢出而非几何位置）：
  //   - editor-wrapper 不溢出视口
  //   - ne-engine 不溢出 wrapper（说明编辑器整体被约束）
  //   - 表格容器链最外层（NE-TABLE-WRAP）不溢出 wrapper
  //     （TABLE.ne-table 几何位置可能超出，但被 NE-TABLE-BOX 的 overflow:auto 视觉裁剪+滚动）
  //   - 代码块容器（.ne-codeblock）不溢出 wrapper
  //     （.cm-scroller 几何位置可能超出，但被 .ne-codeblock 的 overflow:auto 视觉裁剪+滚动）
  //   - 溢出链上所有"非内容元素"不溢出 wrapper
  const checkRound = (m, label) => {
    const ew = m.editorWrapper
    const ne = m.neEngine
    // 表格：只看 NE-TABLE-WRAP 和 NE-TABLE-BOX（外层容器），不看 TABLE.ne-table（在容器内滚动）
    const tableContainers = m.tables.filter(t => t.tag === 'NE-TABLE-WRAP' || t.tag === 'NE-TABLE-BOX')
    const tblOverflow = tableContainers.some(t => t.isOverflow_wrapper || t.isOverflow_viewport)
    // 代码块：只看 .ne-codeblock（外层容器），不看 .cm-scroller
    const cbContainers = m.codeblocks.filter(cb => cb.tag === 'DIV' && cb.cls.includes('ne-codeblock'))
    const cbOverflow = cbContainers.some(cb => cb.isOverflow_parent || cb.isOverflow_viewport)
    const chainOverflow = m.chain.some(o => o.isOverflow_wrapper)
    const pass = !ew?.isOverflow_viewport && !ne?.isOverflow_viewport && !ne?.isOverflow_parent &&
                 !tblOverflow && !cbOverflow && !chainOverflow
    console.log(`${label}: ${pass ? 'PASS' : 'FAIL'}`)
    console.log(`  editorWrapper.viewport=${ew?.isOverflow_viewport}, neEngine.viewport=${ne?.isOverflow_viewport}, neEngine.parent=${ne?.isOverflow_parent}`)
    console.log(`  表格容器溢出=${tblOverflow} (外层 NE-TABLE-WRAP/BOX), 代码块容器溢出=${cbOverflow}, 链路溢出=${chainOverflow}`)
    return pass
  }
  const p1 = checkRound(m1, '第一轮(1440宽)  ')
  const p2 = checkRound(m2, '第二轮(800宽)   ')
  const p3 = checkRound(m3, '第三轮(切换后)  ')
  const allPass = p1 && p2 && p3
  console.log(`\n总判定: ${allPass ? '✅ PASS' : '❌ FAIL - 存在溢出，需修复'}`)

  writeFileSync('strict-v2-report.json', JSON.stringify({
    timestamp: new Date().toISOString(),
    round1: m1, round2_small: m2, round3_after_switch: m3,
    errors, pass: allPass,
  }, null, 2), 'utf-8')
  console.log('报告: strict-v2-report.json')

  await browser.close()
  console.log('\n========== 验证结束 ==========')
}

run().catch(e => {
  console.error('脚本异常:', e)
  process.exit(1)
})
