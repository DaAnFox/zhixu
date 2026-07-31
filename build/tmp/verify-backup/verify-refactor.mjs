/**
 * 重构后验证：布局账目 / 原生编辑器 / 内置 toc / 表格原生行为 / 回归项
 */
import { chromium } from 'playwright'

const VIEWPORT = { width: 1440, height: 900 }

async function main() {
  const browser = await chromium.launch({ headless: true })
  const page = await browser.newPage({ viewport: VIEWPORT })
  const errors = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text().slice(0, 120))
  })

  await page.goto('http://localhost:5199/#/knowledge', { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForTimeout(6000)
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/verify-1-initial.png' })

  // ===== 1. 布局账目 =====
  const layout = await page.evaluate(() => {
    const nav = document.querySelector('.fixed.left-0')
    const sidebar = document.querySelector('.kb-sidebar')
    const main = document.querySelector('.kb-main')
    const wrap = document.querySelector('.editor-scroll-wrap')
    const outline = document.querySelector('.outline-panel')
    const getRect = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { w: Math.round(r.width), x: Math.round(r.left), right: Math.round(r.right) }
    }
    return {
      nav: getRect(nav),
      sidebar: getRect(sidebar),
      main: getRect(main),
      wrap: getRect(wrap),
      outline: getRect(outline),
      outlineDisplay: outline ? getComputedStyle(outline).display : null,
      viewportW: window.innerWidth,
    }
  })
  console.log('=== 1. 布局账目 ===')
  console.log(JSON.stringify(layout, null, 2))
  const navOk = layout.nav && layout.nav.w === 50
  const sidebarOk = layout.sidebar && layout.sidebar.w === 260
  const hostW = layout.main ? layout.main.w : 0
  console.log(`导航50: ${navOk ? '✅' : '❌'} 知识树260: ${sidebarOk ? '✅' : '❌'} 宿主: ${hostW}px 大纲隐藏: ${layout.outlineDisplay === 'none' ? '✅' : '❌'}`)

  // ===== 2. 打开文档，编辑器原生状态 =====
  const docItem = page.locator('.doc-item').first()
  if (await docItem.count() > 0) await docItem.click()
  await page.waitForTimeout(5000)
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/verify-2-editor.png' })

  const editor = await page.evaluate(() => {
    const editorNode = document.querySelector('.ne-editor')
    const engine = document.querySelector('.ne-engine')
    const toc = document.querySelector('.ne-toc-view')
    const wrap = document.querySelector('.editor-scroll-wrap')
    const getRect = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top) }
    }
    return {
      editorClasses: editorNode ? editorNode.className : null,
      engine: getRect(engine),
      enginePadding: engine ? getComputedStyle(engine).padding : null,
      engineOverflowX: engine ? getComputedStyle(engine).overflowX : null,
      toc: getRect(toc),
      tocClasses: toc ? toc.className : null,
      tocDisplay: toc ? getComputedStyle(toc).display : null,
      wrap: getRect(wrap),
      // engine 内容第一层宽度（官方 max-width 750 在内容层）
      engineFirstChild: engine && engine.children[0] ? getRect(engine.children[0]) : null,
      viewportSizeClasses: editorNode ? Array.from(editorNode.classList).filter(c => c.includes('viewport-size')).join(',') : null,
      layoutMode: editorNode ? Array.from(editorNode.classList).filter(c => c.includes('layout-mode')).join(',') : null,
      bodyScrollW: document.body.scrollWidth, bodyClientW: document.body.clientWidth,
      hostScrollW: wrap ? wrap.scrollWidth : null, hostClientW: wrap ? wrap.clientWidth : null,
    }
  })
  console.log('\n=== 2. 编辑器原生状态 ===')
  console.log(JSON.stringify(editor, null, 2))
  console.log(`视口类: ${editor.viewportSizeClasses} | 布局模式: ${editor.layoutMode} | toc显示: ${editor.tocDisplay}`)

  // ===== 3. 表格（原生）=====
  const inject = await page.evaluate(() => {
    const findYuque = () => {
      const visited = new Set()
      const queue = [document.querySelector('.editor-scroll-wrap')]
      while (queue.length) {
        const el = queue.shift()
        if (!el || visited.has(el)) continue
        visited.add(el)
        let inst = el.__vueParentComponent
        let guard = 0
        while (inst && guard < 30) {
          const type = inst.type || {}
          const name = type.name || type.__name || ''
          if (name === 'YuqueRichText') return inst
          inst = inst.parent
          guard++
        }
        for (const child of el.children || []) queue.push(child)
      }
      return null
    }
    const inst = findYuque()
    if (inst && inst.exposed && typeof inst.exposed.appendContent === 'function') {
      inst.exposed.appendContent('<table><tbody><tr><td>单元格1</td><td>单元格2</td><td>单元格3</td></tr><tr><td>数据A</td><td>数据B</td><td>数据C</td></tr></tbody></table>', true)
      return true
    }
    return false
  })
  console.log('\n=== 3. 表格注入:', inject ? 'ok' : 'fail')
  await page.waitForTimeout(2500)

  const tableInfo = await page.evaluate(() => {
    const wrap = document.querySelector('.ne-engine ne-table-wrap')
    const inner = document.querySelector('.ne-engine ne-table-inner-wrap')
    const table = document.querySelector('.ne-engine table.ne-table')
    const host = document.querySelector('.editor-scroll-wrap')
    const getRect = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { w: Math.round(r.width), x: Math.round(r.left), right: Math.round(r.right) }
    }
    return {
      table: getRect(table),
      wrap: getRect(wrap),
      inner: getRect(inner),
      host: getRect(host),
      tableInlineWidth: table ? table.getAttribute('style') : null,
      tableCSWidth: table ? getComputedStyle(table).width : null,
      tableOverflowHost: table && host ? Math.round(table.getBoundingClientRect().right - host.getBoundingClientRect().right) : null,
      innerHScroll: inner ? inner.scrollWidth > inner.clientWidth : null,
      wrapOverflowX: wrap ? getComputedStyle(wrap).overflowX : null,
      innerOverflowX: inner ? getComputedStyle(inner).overflowX : null,
      colWidths: table ? Array.from(table.querySelectorAll('colgroup col')).map(c => c.getAttribute('width')) : null,
    }
  })
  console.log(JSON.stringify(tableInfo, null, 2))
  console.log(`表格 ${tableInfo.table?.w}px vs 宿主 ${tableInfo.host?.w}px, 溢出: ${tableInfo.tableOverflowHost}px, inner滚动: ${tableInfo.innerHScroll}`)
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/verify-3-table.png' })

  // 行控制器（点击聚焦）
  await page.locator('.ne-engine table.ne-table td').first().click()
  await page.waitForTimeout(1000)
  const rowCtrl = await page.evaluate(() => {
    const wrap = document.querySelector('.ne-engine ne-table-wrap')
    const rowCtrl = document.querySelector('.ne-engine .ne-ui-table-row-controller')
    if (!rowCtrl || !wrap) return null
    const rc = rowCtrl.getBoundingClientRect()
    const rw = wrap.getBoundingClientRect()
    const inner = rowCtrl.querySelector('.ne-ui-table-row-controller-inner')
    return {
      rowCtrlX: Math.round(rc.left), wrapX: Math.round(rw.left),
      outsideLeft: Math.round(rw.left - rc.left),
      wrapOverflowX: getComputedStyle(wrap).overflowX,
      innerDisplay: inner ? getComputedStyle(inner).display : null,
      visuallyClipped: getComputedStyle(wrap).overflowX !== 'visible' && rc.left < rw.left,
    }
  })
  console.log('\n=== 4. 行控制器 ===')
  console.log(JSON.stringify(rowCtrl, null, 2))
  console.log(`行控制器可见(未被裁剪): ${rowCtrl?.visuallyClipped === false ? '✅' : '❌'}`)
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/verify-4-rowctrl.png' })

  // ===== 5. 回归项 =====
  console.log('\n=== 5. 回归项 ===')
  console.log('页面水平溢出:', editor.bodyScrollW > editor.bodyClientW ? `❌ ${editor.bodyScrollW}>${editor.bodyClientW}` : '✅ 无')
  console.log('控制台错误:', errors.length === 0 ? '✅ 无' : `❌ ${errors.slice(0, 3).join(' | ')}`)

  await browser.close()
}

main().catch((e) => {
  console.error('脚本异常:', e)
  process.exit(1)
})
