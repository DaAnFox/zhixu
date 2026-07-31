/**
 * 表格滚动条 + 左侧边界区域实测
 * 1. DOM 结构：.ne-ui-table 控制层挂在哪个容器
 * 2. 行控制器（左侧边界）hover 时是否被 wrap overflow 裁剪
 * 3. 超宽表格触发滚动条，检查滚动条样式/层级
 */
import { chromium } from 'playwright'

const VIEWPORT = { width: 1440, height: 900 }

async function openEditor(page) {
  await page.goto('http://localhost:5199/#/knowledge', { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForTimeout(5000)
  const docItem = page.locator('.doc-item').first()
  if (await docItem.count() > 0) await docItem.click()
  await page.waitForTimeout(4000)
}

async function injectTable(page, html) {
  return page.evaluate((h) => {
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
      inst.exposed.appendContent(h, true)
      return true
    }
    return false
  }, html)
}

async function main() {
  const browser = await chromium.launch({ headless: true })
  const page = await browser.newPage({ viewport: VIEWPORT })
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log(`[page.error] ${msg.text()}`)
  })

  // ========== 场景1: 普通表格（修复后状态）==========
  await openEditor(page)
  await injectTable(page, `<table><tbody><tr><td>a</td><td>b</td><td>c</td></tr><tr><td>1</td><td>2</td><td>3</td></tr></tbody></table>`)
  await page.waitForTimeout(2500)

  const s1 = await page.evaluate(() => {
    const wrap = document.querySelector('.ne-engine ne-table-wrap')
    const inner = document.querySelector('.ne-engine ne-table-inner-wrap')
    const box = document.querySelector('.ne-engine ne-table-box')
    const uiTable = document.querySelector('.ne-engine .ne-ui-table')
    const rowController = document.querySelector('.ne-engine .ne-ui-table-row-controller')
    const getRect = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), right: Math.round(r.right) }
    }
    // DOM 结构：.ne-ui-table 的父级
    const uiParent = uiTable ? uiTable.parentElement.tagName : null
    const innerParent = inner ? inner.parentElement.tagName : null
    return {
      wrap: getRect(wrap),
      inner: getRect(inner),
      box: getRect(box),
      uiTable: getRect(uiTable),
      rowController: getRect(rowController),
      uiParent,
      innerParent,
      wrapOverflowX: wrap ? getComputedStyle(wrap).overflowX : null,
      innerOverflowX: inner ? getComputedStyle(inner).overflowX : null,
      wrapScrollW: wrap ? wrap.scrollWidth : null,
      wrapClientW: wrap ? wrap.clientWidth : null,
      innerScrollW: inner ? inner.scrollWidth : null,
      innerClientW: inner ? inner.clientWidth : null,
      rowControllerDisplay: rowController ? getComputedStyle(rowController).display : null,
      rowControllerInnerDisplay: rowController ? getComputedStyle(rowController.querySelector('.ne-ui-table-row-controller-inner')).display : null,
    }
  })
  console.log('=== 场景1 普通表格结构 ===')
  console.log(JSON.stringify(s1, null, 2))

  // hover 表格区域，触发行控制器显示
  await page.mouse.move(700, 500)
  await page.waitForTimeout(800)
  const s1hover = await page.evaluate(() => {
    const wrap = document.querySelector('.ne-engine ne-table-wrap')
    const rowController = document.querySelector('.ne-engine .ne-ui-table-row-controller')
    const inner = rowController ? rowController.querySelector('.ne-ui-table-row-controller-inner') : null
    const getRect = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), right: Math.round(r.right) }
    }
    return {
      wrap: getRect(wrap),
      rowController: getRect(rowController),
      inner: getRect(inner),
      innerDisplay: inner ? getComputedStyle(inner).display : null,
      rowBars: rowController ? rowController.querySelectorAll('.ne-ui-table-row-bar').length : 0,
    }
  })
  console.log('=== 场景1 hover 后行控制器 ===')
  console.log(JSON.stringify(s1hover, null, 2))
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/table-check-1-hover.png' })

  // ========== 场景2: 超宽表格（触发横向滚动）==========
  await page.evaluate(() => {
    const old = document.getElementById('diag-style')
    if (old) old.remove()
  })
  // 清空内容后注入超宽表格
  await injectTable(page, `<table><tbody>${Array.from({ length: 3 }, (_, r) => `<tr>${Array.from({ length: 8 }, (_, c) => `<td>列${c}超宽内容${'x'.repeat(30)}</td>`).join('')}</tr>`).join('')}</tbody></table>`)
  await page.waitForTimeout(2500)

  const s2 = await page.evaluate(() => {
    const wrap = document.querySelector('.ne-engine ne-table-wrap')
    const inner = document.querySelector('.ne-engine ne-table-inner-wrap')
    const table = document.querySelector('.ne-engine table.ne-table')
    const getRect = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { w: Math.round(r.width), x: Math.round(r.left), right: Math.round(r.right) }
    }
    return {
      wrap: getRect(wrap),
      inner: getRect(inner),
      table: getRect(table),
      wrapScrollW: wrap ? wrap.scrollWidth : null,
      wrapClientW: wrap ? wrap.clientWidth : null,
      wrapOverflowX: wrap ? getComputedStyle(wrap).overflowX : null,
      innerScrollW: inner ? inner.scrollWidth : null,
      innerClientW: inner ? inner.clientWidth : null,
      innerOverflowX: inner ? getComputedStyle(inner).overflowX : null,
      hasHScrollbar: wrap ? wrap.scrollWidth > wrap.clientWidth : null,
      // 滚动条样式
      scrollbarCSS: (() => {
        const style = document.createElement('div')
        style.id = 'probe-scrollbar'
        document.body.appendChild(style)
        const cs = getComputedStyle(style)
        style.remove()
        return { webkitScrollbar: !!document.querySelector('style') }
      })(),
    }
  })
  console.log('=== 场景2 超宽表格滚动 ===')
  console.log(JSON.stringify(s2, null, 2))
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/table-check-2-overflow.png' })

  // 检查 wrap 是否有定制滚动条样式（webkit scrollbar）
  const s2scroll = await page.evaluate(() => {
    const wrap = document.querySelector('.ne-engine ne-table-wrap')
    const inner = document.querySelector('.ne-engine ne-table-inner-wrap')
    // 找匹配 ne-table-wrap 的 ::-webkit-scrollbar 规则（从所有 stylesheet 搜）
    const rules = []
    for (const sheet of document.styleSheets) {
      try {
        for (const rule of sheet.cssRules) {
          const sel = rule.selectorText || ''
          if (sel.includes('ne-table-wrap') && (sel.includes('scrollbar'))) {
            rules.push({ sel, css: rule.cssText.slice(0, 120) })
          }
        }
      } catch (e) { /* cross-origin */ }
    }
    return {
      wrapScrollbarRules: rules.slice(0, 10),
      wrapOverflowX: wrap ? getComputedStyle(wrap).overflowX : null,
      innerOverflowX: inner ? getComputedStyle(inner).overflowX : null,
    }
  })
  console.log('=== 场景2 滚动条规则 ===')
  console.log(JSON.stringify(s2scroll, null, 2))

  await browser.close()
}

main().catch((e) => {
  console.error('脚本异常:', e)
  process.exit(1)
})
