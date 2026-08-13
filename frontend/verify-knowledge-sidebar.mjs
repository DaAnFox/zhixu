// 知识模块左侧目录栏重构验证脚本
// 前置:后端服务已启动(http://127.0.0.1:17321),存在演示数据(至少一个账套有分类/文档)
import { chromium } from 'playwright'

const BASE = 'http://127.0.0.1:17321/#/knowledge'

async function main() {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    headless: true,
  })
  const page = await browser.newPage({ viewport: { width: 820, height: 600 } })
  await page.goto(BASE, { waitUntil: 'networkidle' })

  // 1. 侧栏结构:260px、三账套 Tab、底部入口
  const sidebar = page.locator('.knowledge-sidebar').first()
  if (!(await sidebar.isVisible())) throw new Error('sidebar not visible')
  const width = await sidebar.evaluate(el => el.getBoundingClientRect().width)
  if (width !== 260) throw new Error('sidebar width expected 260, got ' + width)
  const tabs = await page.locator('.book-tab').count()
  if (tabs !== 3) throw new Error('expected 3 book tabs, got ' + tabs)
  const trashRow = page.locator('.bottom-row', { hasText: '回收站' }).first()
  if (!(await trashRow.isVisible())) throw new Error('trash entry not visible')

  // 2. 切换账套
  await page.locator('.book-tab', { hasText: '学习' }).click()
  await page.waitForTimeout(400)

  // 3. 搜索过滤与高亮
  const search = page.locator('.search-input')
  await search.fill('笔记')
  await page.waitForTimeout(200)
  const marks = await page.locator('.tree-label mark').count()
  if (marks < 1) throw new Error('no search highlight found')
  await search.fill('')

  // 4. 右键菜单
  const firstRow = page.locator('.tree-row').first()
  if (await firstRow.count()) {
    await firstRow.click({ button: 'right' })
    await page.waitForTimeout(200)
    const menu = page.locator('.context-menu').first()
    if (!(await menu.isVisible())) throw new Error('context menu not visible')
    await page.keyboard.press('Escape')
    await page.mouse.click(10, 10)
  }

  // 5. 回收站入口与视图
  await page.locator('.bottom-row', { hasText: '回收站' }).first().click()
  await page.waitForTimeout(400)
  const bin = page.locator('.bin-pane')
  if (!(await bin.isVisible())) throw new Error('bin pane not visible')
  const specialTab = page.locator('.tab.special-tab', { hasText: '回收站' }).first()
  if (!(await specialTab.isVisible())) throw new Error('special tab not visible')
  await page.locator('.tab.special-tab .tab-close').first().click()
  await page.waitForTimeout(200)

  // 6. 最小窗口无横向溢出
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  if (overflow > 0) throw new Error('horizontal overflow: ' + overflow)

  await page.screenshot({ path: 'verify-knowledge-sidebar.png', fullPage: false })
  await browser.close()
  console.log('VERIFY OK')
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
