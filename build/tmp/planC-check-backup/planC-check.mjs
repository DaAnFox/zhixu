/**
 * 方案C 疑问验证：
 * Q1: 列宽总和超过 688 是否显示滚动条？
 * Q2: 表格与内容区上下 padding？滚动条/渲染效果是否造成后续内容跳动？
 */
import { chromium } from 'playwright'

const VIEWPORT = { width: 1440, height: 900 }

// 方案C 配置模拟
const PLAN_C = `
html body .editor-layout .ne-engine ne-table-wrap { overflow-x: visible !important; }
html body .editor-layout .ne-engine ne-table-inner-wrap { overflow-x: scroll !important; width: auto !important; max-width: none !important; }
html body .editor-layout .ne-engine ne-table-box { display: block !important; width: 100% !important; overflow: hidden !important; }
html body .editor-layout .ne-engine table.ne-table { width: auto !important; max-width: 100% !important; }
`

const TABLE_HTML = `
<table>
  <tbody>
    <tr><td>单元格1</td><td>单元格2</td><td>单元格3</td></tr>
    <tr><td>数据A</td><td>数据B</td><td>数据C</td></tr>
  </tbody>
</table>
<p>表格后的段落内容——用于检测位置跳动。</p>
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
    const hole = document.querySelector('.ne-engine ne-table-hole')
    const wrap = document.querySelector('.ne-engine ne-table-wrap')
    const inner = document.querySelector('.ne-engine ne-table-inner-wrap')
    const box = document.querySelector('.ne-engine ne-table-box')
    const table = document.querySelector('.ne-engine table.ne-table')
    const paras = document.querySelectorAll('.ne-engine p, .ne-engine ne-p')
    const getRect = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), top: Math.round(r.top), bottom: Math.round(r.bottom) }
    }
    const nextPara = paras.length > 0 ? paras[0] : null
    return {
      hole: getRect(hole),
      wrap: getRect(wrap),
      inner: getRect(inner),
      box: getRect(box),
      table: getRect(table),
      nextPara: getRect(nextPara),
      holeMarginTop: hole ? getComputedStyle(hole).marginTop : null,
      holeMarginBottom: hole ? getComputedStyle(hole).marginBottom : null,
      innerPaddingTop: inner ? getComputedStyle(inner).paddingTop : null,
      wrapMarginTop: wrap ? getComputedStyle(wrap).marginTop : null,
      innerOverflowX: inner ? getComputedStyle(inner).overflowX : null,
      wrapOverflowX: wrap ? getComputedStyle(wrap).overflowX : null,
      // 表格底部到段落顶部的间距
      gapToNext: table && nextPara ? Math.round(nextPara.getBoundingClientRect().top - table.getBoundingClientRect().bottom) : null,
      // inner 是否出现横向滚动（scrollW > clientW）
      innerHScroll: inner ? inner.scrollWidth > inner.clientWidth : null,
      innerScrollW: inner ? inner.scrollWidth : null,
      innerClientW: inner ? inner.clientWidth : null,
    }
  })
}

async function main() {
  const browser = await chromium.launch({ headless: true })
  const page = await browser.newPage({ viewport: VIEWPORT })
  await openEditor(page)
  await applyProbe(page, PLAN_C)
  await injectTable(page, TABLE_HTML)
  await page.waitForTimeout(2500)

  // 状态1: 普通（未聚焦）
  console.log('=== 状态1 普通 ===')
  console.log(JSON.stringify(await measure(page), null, 2))

  // 状态2: 点击表格聚焦
  await page.locator('.ne-engine table.ne-table td').first().click()
  await page.waitForTimeout(1000)
  console.log('=== 状态2 聚焦 ===')
  console.log(JSON.stringify(await measure(page), null, 2))
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/planC-1-focus.png' })

  // 状态3: hover 表格（在表格上移动）
  const tb = await page.locator('.ne-engine table.ne-table').boundingBox()
  await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2)
  await page.waitForTimeout(800)
  console.log('=== 状态3 hover ===')
  console.log(JSON.stringify(await measure(page), null, 2))

  // 状态4: 把列宽改到 900（模拟用户拖宽），看是否触发滚动条/跳动
  await page.evaluate(() => {
    const table = document.querySelector('.ne-engine table.ne-table')
    const cols = table.querySelectorAll('colgroup col')
    cols.forEach(c => c.setAttribute('width', '300'))
  })
  await page.waitForTimeout(800)
  console.log('=== 状态4 列宽改900 ===')
  console.log(JSON.stringify(await measure(page), null, 2))
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/planC-2-wide900.png' })

  // 状态5: 列宽改 1200
  await page.evaluate(() => {
    const table = document.querySelector('.ne-engine table.ne-table')
    const cols = table.querySelectorAll('colgroup col')
    cols.forEach(c => c.setAttribute('width', '400'))
  })
  await page.waitForTimeout(800)
  console.log('=== 状态5 列宽改1200 ===')
  console.log(JSON.stringify(await measure(page), null, 2))

  // 状态6: 对比 —— overflow-x: auto vs scroll 的轨道空间（auto 下无滚动时无轨道）
  await page.evaluate(() => {
    const old = document.getElementById('probe-restore')
    if (old) old.remove()
    const style = document.createElement('style')
    style.id = 'probe-restore'
    style.textContent = `
html body .editor-layout .ne-engine ne-table-wrap { overflow-x: visible !important; }
html body .editor-layout .ne-engine ne-table-inner-wrap { overflow-x: auto !important; width: auto !important; max-width: none !important; }
html body .editor-layout .ne-engine ne-table-box { display: block !important; width: 100% !important; overflow: hidden !important; }
html body .editor-layout .ne-engine table.ne-table { width: auto !important; max-width: 100% !important; }
`
    document.head.appendChild(style)
  })
  await page.waitForTimeout(600)
  console.log('=== 状态6 inner 改 overflow-x:auto（对比轨道空间） ===')
  console.log(JSON.stringify(await measure(page), null, 2))

  await browser.close()
}

main().catch((e) => {
  console.error('脚本异常:', e)
  process.exit(1)
})
