/**
 * 表格"回归原生设计"模拟实验
 * 实验A: 完全回归原生（删除项目所有表格覆盖）
 * 实验B: 部分回归（滚动层恢复 inner-wrap + 保留表格宽度自适应约束）
 * 测量: 溢出/裁剪/滚动条/行控制器
 */
import { chromium } from 'playwright'

const VIEWPORT = { width: 1440, height: 900 }

const TABLE_HTML = `<table><tbody><tr><td>单元格1</td><td>单元格2</td><td>单元格3</td></tr><tr><td>数据A</td><td>数据B</td><td>数据C</td></tr></tbody></table>`

// 实验A: 完全回归原生 —— 反向覆盖项目表格规则（选择器需高特异性压过 scoped [data-v]）
const NATIVE_RESTORE = `
html body .editor-layout .ne-engine ne-table-wrap { overflow-x: visible !important; }
html body .editor-layout .ne-engine ne-table-inner-wrap { overflow-x: scroll !important; width: auto !important; max-width: none !important; }
html body .editor-layout .ne-engine ne-table-box { display: inline-block !important; width: auto !important; max-width: none !important; overflow: visible !important; }
html body .editor-layout .ne-engine table.ne-table { width: 750px !important; max-width: none !important; }
`

// 实验B: 部分回归 —— 滚动层回 inner-wrap + 保留表格宽度约束 + wrap 无 overflow
const PARTIAL_RESTORE = `
html body .editor-layout .ne-engine ne-table-wrap { overflow-x: visible !important; }
html body .editor-layout .ne-engine ne-table-inner-wrap { overflow-x: scroll !important; width: auto !important; max-width: none !important; }
html body .editor-layout .ne-engine ne-table-box { display: block !important; width: 100% !important; overflow: hidden !important; }
html body .editor-layout .ne-engine table.ne-table { width: auto !important; max-width: 100% !important; }
`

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

async function applyProbe(page, css) {
  await page.evaluate((css) => {
    const old = document.getElementById('probe-restore')
    if (old) old.remove()
    const style = document.createElement('style')
    style.id = 'probe-restore'
    style.textContent = css
    document.head.appendChild(style)
  }, css)
  await page.waitForTimeout(400)
}

async function measure(page) {
  return page.evaluate(() => {
    const engine = document.querySelector('.ne-engine')
    const wrap = document.querySelector('.ne-engine ne-table-wrap')
    const inner = document.querySelector('.ne-engine ne-table-inner-wrap')
    const box = document.querySelector('.ne-engine ne-table-box')
    const table = document.querySelector('.ne-engine table.ne-table')
    const outline = document.querySelector('.outline-panel')
    const getRect = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { w: Math.round(r.width), x: Math.round(r.left), right: Math.round(r.right) }
    }
    const er = engine.getBoundingClientRect()
    const contentLeft = Math.round(er.left + parseFloat(getComputedStyle(engine).paddingLeft))
    const contentRight = Math.round(er.right - parseFloat(getComputedStyle(engine).paddingRight))
    const contentW = contentRight - contentLeft
    return {
      contentW,
      table: getRect(table),
      wrap: getRect(wrap),
      inner: getRect(inner),
      box: getRect(box),
      outline: getRect(outline),
      engineRight: Math.round(er.right),
      // 溢出判断
      tableOverflowContent: table ? Math.round(table.getBoundingClientRect().right) - contentRight : null,
      tableOverflowEngine: table ? Math.round(table.getBoundingClientRect().right) - Math.round(er.right) : null,
      tableOverflowOutline: table && outline ? Math.round(table.getBoundingClientRect().right) - Math.round(outline.getBoundingClientRect().left) : null,
      // 滚动状态
      wrapScrollW: wrap ? wrap.scrollWidth : null, wrapClientW: wrap ? wrap.clientWidth : null,
      innerScrollW: inner ? inner.scrollWidth : null, innerClientW: inner ? inner.clientWidth : null,
      wrapHScroll: wrap ? wrap.scrollWidth > wrap.clientWidth : null,
      innerHScroll: inner ? inner.scrollWidth > inner.clientWidth : null,
      // 样式
      wrapOverflowX: wrap ? getComputedStyle(wrap).overflowX : null,
      innerOverflowX: inner ? getComputedStyle(inner).overflowX : null,
      boxDisplay: box ? getComputedStyle(box).display : null,
      tableCSWidth: table ? getComputedStyle(table).width : null,
    }
  })
}

async function measureRowCtrl(page) {
  // 点击表格聚焦，测行控制器裁剪
  await page.locator('.ne-engine table.ne-table td').first().click()
  await page.waitForTimeout(1000)
  return page.evaluate(() => {
    const wrap = document.querySelector('.ne-engine ne-table-wrap')
    const rowCtrl = document.querySelector('.ne-engine .ne-ui-table-row-controller')
    const inner = rowCtrl ? rowCtrl.querySelector('.ne-ui-table-row-controller-inner') : null
    const getRect = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { w: Math.round(r.width), x: Math.round(r.left), right: Math.round(r.right) }
    }
    if (!rowCtrl || !wrap) return { innerDisplay: inner ? getComputedStyle(inner).display : null }
    const rc = rowCtrl.getBoundingClientRect()
    const rw = wrap.getBoundingClientRect()
    const visibleLeft = Math.max(rc.left, rw.left)
    const visibleRight = Math.min(rc.right, rw.right)
    const visibleW = Math.max(0, Math.round(visibleRight - visibleLeft))
    return {
      wrap: getRect(wrap),
      rowCtrl: getRect(rowCtrl),
      innerDisplay: inner ? getComputedStyle(inner).display : null,
      clipped: rc.left < rw.left || rc.right > rw.right,
      clippedLeftPx: rw.left - rc.left > 0 ? Math.round(rw.left - rc.left) : 0,
      visibleWidth: visibleW,
    }
  })
}

async function runExperiment(page, name, css) {
  await applyProbe(page, css)
  await injectTable(page, TABLE_HTML)
  await page.waitForTimeout(2500)
  const m = await measure(page)
  console.log(`\n===== ${name} =====`)
  console.log('布局:', JSON.stringify(m, null, 2))
  const row = await measureRowCtrl(page)
  console.log('行控制器:', JSON.stringify(row, null, 2))
  await page.screenshot({ path: `D:/Code/MyTest/GoDemo/frontend/probe-${name.replace(/[^\w\u4e00-\u9fa5]/g, '')}.png` })
}

async function main() {
  const browser = await chromium.launch({ headless: true })

  // 基线（当前修复状态）
  let page = await browser.newPage({ viewport: VIEWPORT })
  await openEditor(page)
  await runExperiment(page, 'A基线-当前修复', '')
  await page.close()

  // 实验B: 完全回归原生
  page = await browser.newPage({ viewport: VIEWPORT })
  await openEditor(page)
  await runExperiment(page, 'B完全回归原生', NATIVE_RESTORE)
  await page.close()

  // 实验C: 部分回归（滚动层回 inner-wrap + 保留宽度约束）
  page = await browser.newPage({ viewport: VIEWPORT })
  await openEditor(page)
  await runExperiment(page, 'C部分回归-滚动层回inner', PARTIAL_RESTORE)
  await page.close()

  await browser.close()
}

main().catch((e) => {
  console.error('脚本异常:', e)
  process.exit(1)
})
