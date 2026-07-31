/**
 * 表格溢出诊断脚本（只读验证，不改代码）
 * 1. 打开知识模块页面
 * 2. 等待编辑器加载
 * 3. 点击工具栏"表格"按钮插入表格
 * 4. 测量表格宽度 vs 编辑区宽度，判断溢出情况
 */
import { chromium } from 'playwright'

const VIEWPORT = { width: 1440, height: 900 }

async function main() {
  const browser = await chromium.launch({ headless: true })
  const page = await browser.newPage({ viewport: VIEWPORT })
  const logs = []
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warn') logs.push(`[${msg.type()}] ${msg.text()}`)
  })

  await page.goto('http://localhost:5199/#/knowledge', { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForTimeout(6000)

  // 截图：初始状态
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/table-diag-1-initial.png' })

  // 左侧树：展开分类并点击第一个文档
  const treeItems = await page.locator('.tree-item').count()
  console.log('树节点数量:', treeItems)
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/table-diag-2-tree.png' })

  // 尝试点击第一个 doc-item
  const docItem = page.locator('.doc-item').first()
  if (await docItem.count() > 0) {
    await docItem.click()
    console.log('已点击第一个文档')
  } else {
    console.log('没有文档节点，尝试点击分类')
    const cat = page.locator('.cat-item').first()
    if (await cat.count() > 0) await cat.click()
    // 也许需要新建文档，但 mock 环境可能有数据
  }
  await page.waitForTimeout(4000)
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/table-diag-3-opened.png' })

  // 测量编辑区
  const editorInfo = await page.evaluate(() => {
    const wrap = document.querySelector('.editor-scroll-wrap')
    const engine = document.querySelector('.ne-engine')
    const body = document.querySelector('.ne-editor-body')
    const getRect = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), right: Math.round(r.right) }
    }
    return {
      wrap: getRect(wrap),
      engine: getRect(engine),
      body: getRect(body),
      viewportW: window.innerWidth,
    }
  })
  console.log('编辑区尺寸:', JSON.stringify(editorInfo, null, 2))

  // 检查工具栏是否有表格按钮
  const toolbarBtns = await page.locator('.ne-ui-toolbar button, .ne-ui-toolbar [role="button"], .ne-ui-toolbar .ne-ui-button').count()
  console.log('工具栏按钮数量:', toolbarBtns)
  const allBtns = await page.evaluate(() => {
    const bar = document.querySelector('.ne-ui-toolbar')
    if (!bar) return []
    return Array.from(bar.querySelectorAll('button, [role="button"], [class*="button"], [class*="btn"]')).map((b, i) => ({
      i,
      title: b.getAttribute('title') || b.getAttribute('aria-label') || b.textContent?.trim().slice(0, 20) || b.className.toString().slice(0, 40),
    }))
  })
  console.log('工具栏元素:', JSON.stringify(allBtns.slice(0, 40), null, 2))
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/table-diag-4-toolbar.png' })

  console.log('--- console logs ---')
  logs.slice(0, 30).forEach(l => console.log(l))
  await browser.close()
}

main().catch((e) => {
  console.error('脚本失败:', e)
  process.exit(1)
})
