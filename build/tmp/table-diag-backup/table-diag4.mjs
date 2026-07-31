/**
 * 表格插入实测 v4：点击"插入"卡片按钮，找表格入口
 */
import { chromium } from 'playwright'

const VIEWPORT = { width: 1440, height: 900 }

async function main() {
  const browser = await chromium.launch({ headless: true })
  const page = await browser.newPage({ viewport: VIEWPORT })
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log(`[page.error] ${msg.text()}`)
  })

  await page.goto('http://localhost:5199/#/knowledge', { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForTimeout(5000)

  const docItem = page.locator('.doc-item').first()
  if (await docItem.count() > 0) await docItem.click()
  await page.waitForTimeout(4000)

  // 聚焦编辑区
  await page.evaluate(() => {
    const engine = document.querySelector('.ne-engine')
    if (engine) engine.click()
  })
  await page.waitForTimeout(1000)

  // 点击 [0] 插入按钮（card-select-button）
  await page.evaluate(() => {
    const btn = document.querySelector('.ne-ui-toolbar-card-select-button')
    if (btn) btn.click()
  })
  await page.waitForTimeout(1500)
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/table-diag-10-insert-panel.png' })

  // 枚举弹出面板内容
  const panelInfo = await page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0
    }
    // 找所有可见的弹出层
    const layers = Array.from(document.querySelectorAll('[class*="popover"], [class*="dropdown"], [class*="panel"], [class*="menu"], [class*="picker"], [class*="modal"], [class*="tooltip"]')).filter(vis)
    const result = layers.map((el, li) => {
      const texts = Array.from(el.querySelectorAll('button, [class*="item"], [class*="card"], li, [role="menuitem"], [class*="option"]'))
        .filter(vis)
        .map(b => (b.textContent || '').trim().slice(0, 16))
        .filter(t => t.length > 0)
        .slice(0, 30)
      return { layer: li, cls: el.className.toString().slice(0, 70), texts }
    })
    return result
  })
  console.log('弹出面板:', JSON.stringify(panelInfo, null, 2))

  // 找包含"表格"的可见元素
  const tableEntry = await page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0
    }
    const all = Array.from(document.querySelectorAll('button, [class*="item"], [class*="card"], li, [role="menuitem"]'))
      .filter(vis)
      .filter(el => /表格/.test((el.textContent || '').trim()))
      .map(el => ({ tag: el.tagName, txt: (el.textContent || '').trim().slice(0, 20), cls: el.className?.toString?.().slice(0, 60) || '' }))
    return all.slice(0, 10)
  })
  console.log('表格入口:', JSON.stringify(tableEntry, null, 2))

  // 点击表格入口
  if (tableEntry.length > 0) {
    await page.evaluate(() => {
      const vis = (el) => {
        const r = el.getBoundingClientRect()
        return r.width > 0 && r.height > 0
      }
      const all = Array.from(document.querySelectorAll('button, [class*="item"], [class*="card"], li, [role="menuitem"]'))
        .filter(vis)
        .filter(el => /表格/.test((el.textContent || '').trim()))
      if (all[0]) all[0].click()
    })
    console.log('已点击表格入口')
    await page.waitForTimeout(1500)
    await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/table-diag-11-table-picker.png' })
  }

  // 现在测量表格是否出现
  const measure = await page.evaluate(() => {
    const engine = document.querySelector('.ne-engine')
    const wrap = document.querySelector('.editor-scroll-wrap')
    const getRect = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), right: Math.round(r.right) }
    }
    const tables = Array.from(document.querySelectorAll('.ne-engine table, .ne-engine ne-table'))
      .map((t, i) => {
        const r = t.getBoundingClientRect()
        const wrapEl = t.closest('ne-table-wrap') || t.closest('.ne-table-wrap')
        const boxEl = t.closest('ne-table-box') || t.closest('.ne-table-box')
        const innerEl = t.closest('ne-table-inner-wrap') || t.closest('.ne-table-inner-wrap')
        const holeEl = t.closest('ne-table-hole') || t.closest('.ne-table-hole')
        return {
          i, tag: t.tagName.toLowerCase(),
          cls: t.className.toString().slice(0, 50),
          w: Math.round(r.width), x: Math.round(r.left), right: Math.round(r.right),
          wrapRect: getRect(wrapEl), boxRect: getRect(boxEl), innerRect: getRect(innerEl), holeRect: getRect(holeEl),
          inlineWidth: t.getAttribute('width'), styleWidth: t.style.width,
          colgroupCols: t.querySelectorAll('colgroup col').length,
          colWidths: Array.from(t.querySelectorAll('colgroup col')).map(c => c.getAttribute('width') || c.style.width),
        }
      })
    return {
      engine: getRect(engine), wrap: getRect(wrap), viewportW: window.innerWidth, tables,
      hasTableWrap: !!document.querySelector('.ne-engine ne-table-wrap'),
      bodyScrollW: document.body.scrollWidth, bodyClientW: document.body.clientWidth,
    }
  })
  console.log('表格实测:', JSON.stringify(measure, null, 2))

  await browser.close()
}

main().catch((e) => {
  console.error('脚本失败:', e)
  process.exit(1)
})
