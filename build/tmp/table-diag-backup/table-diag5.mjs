/**
 * 表格插入实测 v5：Playwright 真实点击插入按钮，dump 所有可见弹层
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

  // Playwright 真实点击 card-select-button
  const insertBtn = page.locator('.ne-ui-toolbar-card-select-button')
  if (await insertBtn.count() > 0) {
    await insertBtn.click({ force: true })
    console.log('已真实点击插入按钮')
  } else {
    console.log('未找到插入按钮')
  }
  await page.waitForTimeout(2000)
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/table-diag-12-insert-panel.png' })

  // dump 所有可见的弹层元素（更宽的选择器范围）
  const layers = await page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect()
      return r.width > 2 && r.height > 2
    }
    const all = Array.from(document.querySelectorAll('body *'))
      .filter(el => vis(el) && el.children.length === 0)
      .map(el => {
        const txt = (el.textContent || '').trim().slice(0, 24)
        if (!txt) return null
        // 只收集文字性叶节点，避免洪水
        return { tag: el.tagName, txt, cls: (el.className?.toString?.() || '').slice(0, 50) }
      })
      .filter(Boolean)
    // 找到 popover 层
    const popovers = Array.from(document.querySelectorAll('.ant-popover, .ant-dropdown, [class*="popup"], [class*="popover"], [class*="select-dropdown"], [class*="card-picker"], [class*="brick"], [class*="insert"]'))
      .filter(vis)
      .map(el => ({
        cls: el.className.toString().slice(0, 90),
        w: Math.round(el.getBoundingClientRect().width),
        h: Math.round(el.getBoundingClientRect().height),
        z: getComputedStyle(el).zIndex,
        txt: (el.textContent || '').trim().slice(0, 120),
      }))
    return { leafTexts: all.slice(-60), popovers: popovers.slice(-15) }
  })
  console.log('弹层信息:', JSON.stringify(layers, null, 2))

  await browser.close()
}

main().catch((e) => {
  console.error('脚本失败:', e)
  process.exit(1)
})
