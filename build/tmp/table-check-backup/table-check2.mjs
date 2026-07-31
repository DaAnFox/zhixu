/**
 * 表格左侧边界/滚动条 深度验证 v2
 * 1. 点击表格聚焦后行控制器是否显示
 * 2. 行控制器是否被 wrap overflow 裁剪（视觉）
 * 3. colgroup 总和 > 内容区 是否触发滚动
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

  // ===== 场景A: 点击表格聚焦，看行控制器 =====
  await openEditor(page)
  await injectTable(page, `<table><tbody><tr><td>a</td><td>b</td><td>c</td></tr><tr><td>1</td><td>2</td><td>3</td></tr></tbody></table>`)
  await page.waitForTimeout(2500)

  // 点击表格第一个单元格
  const cell = page.locator('.ne-engine table.ne-table td').first()
  await cell.click()
  await page.waitForTimeout(1200)

  const a1 = await page.evaluate(() => {
    const wrap = document.querySelector('.ne-engine ne-table-wrap')
    const rowCtrl = document.querySelector('.ne-engine .ne-ui-table-row-controller')
    const inner = rowCtrl ? rowCtrl.querySelector('.ne-ui-table-row-controller-inner') : null
    const getRect = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top) }
    }
    // 检查 wrap 的 overflow 是否裁剪行控制器：对比元素 rect 与 wrap rect 的几何包含关系
    const rw = wrap.getBoundingClientRect()
    const rc = rowCtrl.getBoundingClientRect()
    return {
      wrapFocused: wrap.classList.contains('ne-table-focus'),
      wrap: getRect(wrap),
      rowCtrl: getRect(rowCtrl),
      inner: getRect(inner),
      innerDisplay: inner ? getComputedStyle(inner).display : null,
      rowBarCount: rowCtrl ? rowCtrl.querySelectorAll('.ne-ui-table-row-bar').length : 0,
      // 行控制器可见部分（与 wrap 的交集）
      visibleLeft: Math.max(rc.left, rw.left),
      visibleRight: Math.min(rc.right, rw.right),
      clipped: rc.left < rw.left || rc.right > rw.right,
      clippedLeftPx: rw.left - rc.left > 0 ? Math.round(rw.left - rc.left) : 0,
    }
  })
  console.log('=== 场景A 点击聚焦后 ===')
  console.log(JSON.stringify(a1, null, 2))
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/table-check-3-focus.png' })

  // 焦点后 hover 表格（看看是否有变化）
  await page.mouse.move(600, 450)
  await page.waitForTimeout(800)
  const a2 = await page.evaluate(() => {
    const rowCtrl = document.querySelector('.ne-engine .ne-ui-table-row-controller')
    const inner = rowCtrl ? rowCtrl.querySelector('.ne-ui-table-row-controller-inner') : null
    return {
      innerDisplay: inner ? getComputedStyle(inner).display : null,
    }
  })
  console.log('=== 场景A hover 后 ===')
  console.log(JSON.stringify(a2, null, 2))

  // ===== 场景B: colgroup 总和 > 内容区（1200px）触发滚动 =====
  await injectTable(page, `<table><colgroup><col width="400"><col width="400"><col width="400"></colgroup><tbody><tr><td>一</td><td>二</td><td>三</td></tr><tr><td>1</td><td>2</td><td>3</td></tr></tbody></table>`)
  await page.waitForTimeout(2500)
  const b1 = await page.evaluate(() => {
    const wrap = document.querySelector('.ne-engine ne-table-wrap')
    const inner = document.querySelector('.ne-engine ne-table-inner-wrap')
    const table = document.querySelector('.ne-engine table.ne-table')
    const getRect = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { w: Math.round(r.width), x: Math.round(r.left), right: Math.round(r.right) }
    }
    const colWidths = Array.from(table.querySelectorAll('colgroup col')).map(c => c.getAttribute('width'))
    return {
      wrap: getRect(wrap), inner: getRect(inner), table: getRect(table),
      colWidths,
      wrapScrollW: wrap.scrollWidth, wrapClientW: wrap.clientWidth,
      innerScrollW: inner.scrollWidth, innerClientW: inner.clientWidth,
      hasHScrollbar: wrap.scrollWidth > wrap.clientWidth,
      tableCSWidth: getComputedStyle(table).width,
    }
  })
  console.log('=== 场景B 1200px colgroup ===')
  console.log(JSON.stringify(b1, null, 2))
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/table-check-4-wide.png' })

  // ===== 场景C: 单行 nowrap 长内容 =====
  await injectTable(page, `<table><tbody><tr><td style="white-space:nowrap">${'超长不换行内容'.repeat(50)}</td><td>b</td></tr></tbody></table>`)
  await page.waitForTimeout(2500)
  const c1 = await page.evaluate(() => {
    const wrap = document.querySelector('.ne-engine ne-table-wrap')
    const table = document.querySelector('.ne-engine table.ne-table')
    return {
      wrapScrollW: wrap.scrollWidth, wrapClientW: wrap.clientWidth,
      hasHScrollbar: wrap.scrollWidth > wrap.clientWidth,
      tableW: Math.round(table.getBoundingClientRect().width),
    }
  })
  console.log('=== 场景C nowrap 长内容 ===')
  console.log(JSON.stringify(c1, null, 2))

  await browser.close()
}

main().catch((e) => {
  console.error('脚本异常:', e)
  process.exit(1)
})
