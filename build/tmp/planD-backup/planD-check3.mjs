/**
 * 方案D 验证 v3：用 CSSOM 删除项目表格覆盖规则（真正回归原生表格）
 * 验证: 690 新建不溢出 → 拖拽变宽触发滚动 → 行控制器可见 → 旧750可滚动不压大纲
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

/** 删除项目 scoped 样式中表格相关覆盖（wrap/inner/box/table 规则） */
async function removeProjectTableRules(page) {
  await page.evaluate(() => {
    for (const sheet of document.styleSheets) {
      try {
        const rules = sheet.cssRules
        const toRemove = []
        for (let i = 0; i < rules.length; i++) {
          const sel = rules[i].selectorText || ''
          // 只删带 data-v 的项目表格覆盖
          if (sel.includes('[data-v') && (
            sel.includes('ne-table-wrap') ||
            sel.includes('ne-table-inner-wrap') ||
            sel.includes('ne-table-box') ||
            (sel.includes('table.ne-table') || sel.includes('.ne-table'))
          )) {
            // 保留 hover 去阴影规则（用户要求）
            if (sel.includes(':hover') && sel.includes('ne-table')) continue
            toRemove.push(i)
          }
        }
        for (let i = toRemove.length - 1; i >= 0; i--) {
          try {
            sheet.deleteRule(toRemove[i])
          } catch (e) { /* ignore */ }
        }
      } catch (e) { /* cross-origin skip */ }
    }
  })
  await page.waitForTimeout(400)
}

async function measure(page) {
  return page.evaluate(() => {
    const wrap = document.querySelector('.ne-engine ne-table-wrap')
    const inner = document.querySelector('.ne-engine ne-table-inner-wrap')
    const table = document.querySelector('.ne-engine table.ne-table')
    const outline = document.querySelector('.outline-panel')
    const getRect = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { w: Math.round(r.width), x: Math.round(r.left), right: Math.round(r.right) }
    }
    return {
      table: getRect(table),
      inner: getRect(inner),
      wrap: getRect(wrap),
      outline: getRect(outline),
      tableOverflowInner: table && inner ? Math.round(table.getBoundingClientRect().right - inner.getBoundingClientRect().right) : null,
      tableOverflowOutline: table && outline ? Math.round(table.getBoundingClientRect().right - outline.getBoundingClientRect().left) : null,
      innerHScroll: inner ? inner.scrollWidth > inner.clientWidth : null,
      innerScrollW: inner ? inner.scrollWidth : null,
      innerClientW: inner ? inner.clientWidth : null,
      innerOverflowX: inner ? getComputedStyle(inner).overflowX : null,
      wrapOverflowX: wrap ? getComputedStyle(wrap).overflowX : null,
      colWidths: table ? Array.from(table.querySelectorAll('colgroup col')).map(c => c.getAttribute('width')) : null,
      tableCSWidth: table ? getComputedStyle(table).width : null,
      tableInlineWidth: table ? table.getAttribute('style') : null,
    }
  })
}

async function main() {
  const browser = await chromium.launch({ headless: true })
  const page = await browser.newPage({ viewport: VIEWPORT })
  await openEditor(page)
  await removeProjectTableRules(page)

  // 场景1: 690 均分（$J=690 新建）
  await injectTable(page, `<table style="width:690px"><colgroup><col width="230"><col width="230"><col width="230"></colgroup><tbody><tr><td>单元格1</td><td>单元格2</td><td>单元格3</td></tr><tr><td>数据A</td><td>数据B</td><td>数据C</td></tr></tbody></table>`)
  await page.waitForTimeout(2500)
  console.log('=== 场景1: 690均分（$J=690 新建）===')
  console.log(JSON.stringify(await measure(page), null, 2))

  // 场景2: 模拟拖拽重渲染（col + inline width 同步 900）
  await page.evaluate(() => {
    const table = document.querySelector('.ne-engine table.ne-table')
    table.style.width = '900px'
  })
  await page.waitForTimeout(800)
  console.log('=== 场景2: 拖宽900 ===')
  console.log(JSON.stringify(await measure(page), null, 2))
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/planD3-1-wide900.png' })

  // 场景3: 行控制器（点击聚焦）
  await page.locator('.ne-engine table.ne-table td').first().click()
  await page.waitForTimeout(1000)
  const row = await page.evaluate(() => {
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
  console.log('=== 场景3: 行控制器 ===')
  console.log(JSON.stringify(row, null, 2))
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/planD3-2-rowctrl.png' })

  // 场景4: 旧表格 750
  const page2 = await browser.newPage({ viewport: VIEWPORT })
  await openEditor(page2)
  await removeProjectTableRules(page2)
  await injectTable(page2, `<table style="width:750px"><colgroup><col width="250"><col width="250"><col width="250"></colgroup><tbody><tr><td>旧表1</td><td>旧表2</td><td>旧表3</td></tr><tr><td>a</td><td>b</td><td>c</td></tr></tbody></table>`)
  await page2.waitForTimeout(2500)
  console.log('=== 场景4: 旧表格750 ===')
  console.log(JSON.stringify(await measure(page2), null, 2))
  await page2.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/planD3-3-old750.png' })

  await browser.close()
}

main().catch((e) => {
  console.error('脚本异常:', e)
  process.exit(1)
})
