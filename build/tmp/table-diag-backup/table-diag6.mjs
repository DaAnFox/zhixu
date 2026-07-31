/**
 * 表格插入实测 v6：键盘输入 markdown 表格语法触发创建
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

  // 聚焦并清空编辑器：点击编辑区，Ctrl+A 后删除（页面有兜底逻辑）
  await page.evaluate(() => {
    const engine = document.querySelector('.ne-engine')
    if (engine) engine.click()
  })
  await page.waitForTimeout(800)

  // 清空现有内容
  await page.keyboard.press('Control+a')
  await page.waitForTimeout(300)
  await page.keyboard.press('Delete')
  await page.waitForTimeout(500)

  // 输入 markdown 表格语法
  await page.keyboard.type('|姓名|年龄|城市|')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(1200)
  await page.keyboard.type('|张三|25|上海|')
  await page.waitForTimeout(800)
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/table-diag-13-markdown.png' })

  // 测量表格
  const measure = await page.evaluate(() => {
    const engine = document.querySelector('.ne-engine')
    const wrap = document.querySelector('.editor-scroll-wrap')
    const getRect = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), right: Math.round(r.right) }
    }
    const tables = Array.from(document.querySelectorAll('.ne-engine table'))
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
          colWidths: Array.from(t.querySelectorAll('colgroup col')).map(c => c.getAttribute('width') || c.style.width || ''),
        }
      })
    // 检查编辑器容器水平溢出
    const overflow = {
      editorBodyScrollW: document.querySelector('.ne-editor-body')?.scrollWidth,
      editorBodyClientW: document.querySelector('.ne-editor-body')?.clientWidth,
      wrapScrollW: wrap?.scrollWidth,
      wrapClientW: wrap?.clientWidth,
      engineScrollW: engine?.scrollWidth,
      engineClientW: engine?.clientWidth,
      bodyScrollW: document.body.scrollWidth,
      bodyClientW: document.body.clientWidth,
      outlinePanel: getRect(document.querySelector('.outline-panel')),
    }
    return { engine: getRect(engine), wrap: getRect(wrap), viewportW: window.innerWidth, tables, overflow }
  })
  console.log('表格实测:', JSON.stringify(measure, null, 2))

  await browser.close()
}

main().catch((e) => {
  console.error('脚本失败:', e)
  process.exit(1)
})
