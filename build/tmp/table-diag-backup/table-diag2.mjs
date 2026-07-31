/**
 * 表格插入实测脚本：点击工具栏"表格"按钮，插入表格，测量渲染宽度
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

  // 打开第一个文档
  const docItem = page.locator('.doc-item').first()
  if (await docItem.count() > 0) {
    await docItem.click()
    console.log('已点击第一个文档')
  }
  await page.waitForTimeout(4000)

  // 枚举工具栏按钮完整信息
  const btnInfo = await page.evaluate(() => {
    const bar = document.querySelector('.ne-ui-toolbar')
    if (!bar) return []
    return Array.from(bar.querySelectorAll('button, [role="button"]'))
      .map((b, i) => ({
        i,
        title: (b.getAttribute('title') || b.getAttribute('aria-label') || b.textContent?.trim() || '').slice(0, 30),
        cls: b.className.toString().slice(0, 60),
        disabled: b.disabled || b.getAttribute('aria-disabled') === 'true',
      }))
  })
  console.log('工具栏按钮:')
  btnInfo.forEach(b => console.log(`  [${b.i}] title="${b.title}" cls=${b.cls} disabled=${b.disabled}`))

  // 找表格按钮：title 含 "表格" 或 class 含 table
  const tableBtnIdx = btnInfo.findIndex(b => /表格|table/i.test(b.title + ' ' + b.cls) && !b.disabled)
  console.log('表格按钮索引:', tableBtnIdx)

  if (tableBtnIdx >= 0) {
    // 点击表格按钮（可能是下拉，先点）
    const btn = page.locator('.ne-ui-toolbar button, .ne-ui-toolbar [role="button"]').nth(tableBtnIdx)
    await btn.click()
    await page.waitForTimeout(1500)

    // 可能弹出下拉选择（如 插入表格 面板），截图看
    await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/table-diag-5-after-click.png' })

    // 检查是否出现表格插入面板（如插入表格的面板，可能包含 3x3 网格）
    const panels = await page.evaluate(() => {
      const all = Array.from(document.querySelectorAll('[class*="dropdown"], [class*="popover"], [class*="panel"], [class*="menu"], [class*="picker"], [class*="table-picker"]'))
        .filter(el => el.offsetParent !== null || el.getBoundingClientRect().width > 0)
        .map(el => ({ cls: el.className.toString().slice(0, 80), w: Math.round(el.getBoundingClientRect().width) }))
      return all.slice(0, 20)
    })
    console.log('可见面板:', JSON.stringify(panels, null, 2))

    // 尝试查找"插入表格"面板里的可点击单元格（通常是 grid）
    const gridCells = await page.locator('[class*="table-picker"] td, [class*="table-picker"] .cell, [class*="picker"] [class*="cell"]').count()
    console.log('表格选择器单元格数量:', gridCells)
    await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/table-diag-6-panel.png' })

    // 如果面板里有单元格，点右下角（比如第3行第3列）
    if (gridCells > 0) {
      await page.locator('[class*="table-picker"] td, [class*="table-picker"] .cell, [class*="picker"] [class*="cell"]').last().click()
      await page.waitForTimeout(2000)
      console.log('已点击表格选择器')
    }
  }

  await page.waitForTimeout(1000)
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/table-diag-7-inserted.png' })

  // 测量表格 DOM 结构
  const measure = await page.evaluate(() => {
    const engine = document.querySelector('.ne-engine')
    const wrap = document.querySelector('.editor-scroll-wrap')
    const getRect = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), right: Math.round(r.right) }
    }
    const tables = Array.from(document.querySelectorAll('.ne-engine table, .ne-engine ne-table, .ne-engine table.ne-table'))
      .map((t, i) => {
        const r = t.getBoundingClientRect()
        const wrapEl = t.closest('ne-table-wrap') || t.closest('.ne-table-wrap')
        const boxEl = t.closest('ne-table-box') || t.closest('.ne-table-box')
        return {
          i,
          tag: t.tagName.toLowerCase(),
          cls: t.className.toString().slice(0, 50),
          w: Math.round(r.width),
          x: Math.round(r.left),
          right: Math.round(r.right),
          wrapRect: getRect(wrapEl),
          boxRect: getRect(boxEl),
          inlineWidth: t.getAttribute('width'),
          styleWidth: t.style.width,
          colgroupCols: t.querySelectorAll('colgroup col').length,
        }
      })
    return {
      engine: getRect(engine),
      wrap: getRect(wrap),
      viewportW: window.innerWidth,
      tables,
      hasTableWrap: !!document.querySelector('.ne-engine ne-table-wrap'),
    }
  })
  console.log('表格实测:', JSON.stringify(measure, null, 2))

  await browser.close()
}

main().catch((e) => {
  console.error('脚本失败:', e)
  process.exit(1)
})
