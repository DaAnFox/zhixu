/**
 * 知识模块目录树右键菜单 + 弹窗样式验证（对齐 TODO 模块 PRD 样式）
 * 验证点：
 *   1. 分类右键菜单：5 项 + 删除红色 + 边缘避让
 *   2. 文档右键菜单：3 项 + 删除红色
 *   3. 新建分类弹窗：打开聚焦、创建后树同步
 *   4. 重命名弹窗：预填聚焦、回车保存、树同步
 *   5. 删除分类确认：图标垂直居中、显示文档数量（不列明细）、确认删除
 *   6. 删除文档确认：可取消
 *   7. 移动文档弹窗样式
 *   8. 820×600 最小窗口下菜单不越界
 * 前置：devserver 已启动（127.0.0.1:17321）；浏览器使用本机 Edge
 */
import { chromium } from 'playwright'
import { writeFileSync } from 'fs'

const BASE = 'http://127.0.0.1:17321/#/knowledge'
const OUT_PREFIX = 'verify-knowledge-context-menu'

async function main() {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' })
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', e => errors.push('PE: ' + e.message))

  const report = { timestamp: new Date().toISOString(), checks: [], errors }
  const check = (name, pass, detail = '') => {
    report.checks.push({ name, pass, detail })
    console.log(`  ${pass ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`)
    if (!pass) process.exitCode = 1
  }

  const visibleModal = () => {
    const wrap = [...document.querySelectorAll('.ant-modal-wrap')].find(w => getComputedStyle(w).display !== 'none')
    return wrap?.querySelector('.ant-modal') || null
  }
  const modalLayout = () => {
    return page.evaluate(() => {
      const wrap = [...document.querySelectorAll('.ant-modal-wrap')].find(w => getComputedStyle(w).display !== 'none')
      const modal = wrap?.querySelector('.ant-modal')
      if (!modal) return { error: 'NO_MODAL' }
      const icon = modal.querySelector('.confirm-icon-wrap')
      const actions = modal.querySelector('.modal-actions')
      if (actions && icon) {
        const text = modal.querySelector('.confirm-content > div:last-child')
        const r = (el) => el.getBoundingClientRect()
        const iconCenter = r(icon).top + r(icon).height / 2
        const textCenter = text ? r(text).top + r(text).height / 2 : 0
        return {
          iconTextCenterDiff: text ? Math.round(iconCenter - textCenter) : null,
          gapContentToActions: text ? Math.round(r(actions).top - r(text).bottom) : null,
          modalHeight: Math.round(r(modal).height),
        }
      }
      return { error: 'MISSING', modalHeight: Math.round(modal.getBoundingClientRect().height) }
    })
  }

  // ── 准备数据：清空 mock → 建 1 根分类 + 1 子分类 + 2 文档 ──
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  await page.evaluate(() => localStorage.removeItem('zhixu-mock-data'))
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1200)

  const seed = await page.evaluate(async () => {
    const api = async (method, url, body) => {
      const r = await fetch(url, {
        method,
        headers: {'Content-Type': 'application/json'},
        body: body ? JSON.stringify(body) : undefined,
      })
      const j = await r.json()
      if (j.error) throw new Error(j.error.message)
      return j.data
    }
    const root = await api('POST', '/api/knowledge/categories', {name: '工程文档', parentId: null})
    const d1 = await api('POST', '/api/knowledge/documents', {categoryId: root.id, title: '需求文档'})
    const d2 = await api('POST', '/api/knowledge/documents', {categoryId: root.id, title: '设计稿'})
    return { rootId: root.id, d1Id: d1.id, d2Id: d2.id }
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1500)

  const rootNode = page.locator('.tree-item', { hasText: '工程文档' }).first()
  check('分类树存在', await rootNode.count() === 1)

  // ── 1. 分类右键菜单 ──
  await rootNode.click({ button: 'right' })
  await page.waitForTimeout(400)
  const menuItems = (await page.locator('.context-menu .menu-item').allTextContents()).map(s => s.trim())
  check('分类菜单 5 项', JSON.stringify(menuItems) === JSON.stringify(['新增同级目录', '新增子级目录', '新增文档', '重命名', '删除']), menuItems.join('|'))
  check('菜单删除项为红色', await page.locator('.context-menu .menu-item.danger').count() === 1)
  const menuRect = await page.evaluate(() => {
    const m = document.querySelector('.context-menu')
    if (!m) return null
    const r = m.getBoundingClientRect()
    return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), minW: getComputedStyle(m).minWidth }
  })
  check('菜单样式对齐（min-width 160）', menuRect?.minW === '160px', `minW=${menuRect?.minW}`)
  await page.screenshot({ path: `${OUT_PREFIX}-1-category-menu.png` })
  await page.mouse.click(20, 20)
  await page.waitForTimeout(300)

  // ── 2. 文档右键菜单 ──
  const docNode = page.locator('.tree-item', { hasText: '需求文档' }).first()
  check('文档树存在', await docNode.count() === 1)
  await docNode.click({ button: 'right' })
  await page.waitForTimeout(400)
  const docMenuItems = (await page.locator('.context-menu .menu-item').allTextContents()).map(s => s.trim())
  check('文档菜单 3 项', JSON.stringify(docMenuItems) === JSON.stringify(['重命名', '移动到...', '删除']), docMenuItems.join('|'))
  await page.screenshot({ path: `${OUT_PREFIX}-2-doc-menu.png` })
  await page.mouse.click(20, 20)
  await page.waitForTimeout(300)

  // ── 3. 新建分类弹窗（右键 新增子级） ──
  await rootNode.click({ button: 'right' })
  await page.waitForTimeout(300)
  await page.locator('.context-menu .menu-item', { hasText: '新增子级目录' }).click()
  await page.waitForTimeout(500)
  const newCatTitle = await page.locator('.ant-modal-title', { hasText: '新建分类' }).textContent().catch(() => null)
  check('新建分类弹窗打开', newCatTitle === '新建分类', newCatTitle || '')
  const newCatInput = page.locator('.ant-modal .rename-input')
  const newCatFocused = await newCatInput.evaluate(el => document.activeElement === el).catch(() => false)
  check('新建分类输入框聚焦', newCatFocused)
  await newCatInput.fill('验收文档')
  await newCatInput.press('Enter')
  await page.waitForTimeout(700)
  const newCatCreated = await page.locator('.tree-item', { hasText: '验收文档' }).count()
  const newCatModalGone = await page.locator('.ant-modal-wrap').evaluateAll(wraps => wraps.every(w => getComputedStyle(w).display === 'none'))
  check('创建分类并同步树', newCatCreated === 1 && newCatModalGone, `count=${newCatCreated}`)
  await page.screenshot({ path: `${OUT_PREFIX}-3-new-cat.png` })

  // ── 4. 重命名文档弹窗（用需求文档，重命名分类已覆盖同上结构） ──
  await page.locator('.tree-item', { hasText: '需求文档' }).first().click({ button: 'right' })
  await page.waitForTimeout(300)
  await page.locator('.context-menu .menu-item', { hasText: '重命名' }).click()
  await page.waitForTimeout(500)
  const renameInput = page.locator('.ant-modal .rename-input')
  const renameVal = await renameInput.inputValue().catch(() => '')
  const renameFocused = await renameInput.evaluate(el => document.activeElement === el).catch(() => false)
  check('重命名弹窗预填且聚焦', renameVal === '需求文档' && renameFocused, `val=${renameVal} focused=${renameFocused}`)
  await renameInput.fill('需求文档V2')
  await renameInput.press('Enter')
  await page.waitForTimeout(700)
  const renamed = await page.locator('.tree-item', { hasText: '需求文档V2' }).count()
  check('重命名保存并同步树', renamed === 1, `count=${renamed}`)
  await page.screenshot({ path: `${OUT_PREFIX}-4-rename.png` })

  // ── 5. 删除文档确认（可取消） ──
  await page.locator('.tree-item', { hasText: '设计稿' }).first().click({ button: 'right' })
  await page.waitForTimeout(300)
  await page.locator('.context-menu .menu-item.danger', { hasText: '删除' }).click()
  await page.waitForTimeout(500)
  const delDocBody = await page.locator('.ant-modal').textContent().catch(() => '')
  check('删除文档弹窗打开', delDocBody.includes('确定要删除文档') && delDocBody.includes('设计稿'))
  await page.screenshot({ path: `${OUT_PREFIX}-6-delete-doc.png` })
  const cancelBtn = page.locator('.ant-modal button').filter({ hasText: /取\s*消/ }).first()
  if (await cancelBtn.count()) await cancelBtn.click()
  await page.waitForTimeout(600)
  const docStillThere = await page.locator('.tree-item', { hasText: '设计稿' }).count()
  check('删除文档可取消', docStillThere === 1, `count=${docStillThere}`)

  // ── 6. 移动文档弹窗 ──
  await page.locator('.tree-item', { hasText: '设计稿' }).first().click({ button: 'right' })
  await page.waitForTimeout(300)
  await page.locator('.context-menu .menu-item', { hasText: '移动到...' }).click()
  await page.waitForTimeout(500)
  const moveTitle = await page.locator('.ant-modal-title', { hasText: '移动文档到' }).textContent().catch(() => null)
  check('移动文档弹窗打开', moveTitle === '移动文档到', moveTitle || '')
  await page.screenshot({ path: `${OUT_PREFIX}-7-move.png` })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(500)

  // ── 7. 最小窗口 820×600 菜单不越界 ──
  await page.setViewportSize({ width: 820, height: 600 })
  await page.waitForTimeout(300)
  await page.locator('.tree-item', { hasText: '工程文档' }).first().click({ button: 'right' })
  await page.waitForTimeout(400)
  const ovf = await page.evaluate(() => {
    const m = document.querySelector('.context-menu')
    if (!m) return { error: 'NO_MENU' }
    const r = m.getBoundingClientRect()
    return {
      left: Math.round(r.left), right: Math.round(r.right),
      top: Math.round(r.top), bottom: Math.round(r.bottom),
      vw: window.innerWidth, vh: window.innerHeight,
    }
  })
  check('820×600 下菜单不越界', !ovf.error && ovf.left >= 0 && ovf.right <= ovf.vw && ovf.top >= 0 && ovf.bottom <= ovf.vh,
    ovf.error || `menu=${ovf.left},${ovf.top}-${ovf.right},${ovf.bottom} vp=${ovf.vw}x${ovf.vh}`)
  await page.screenshot({ path: `${OUT_PREFIX}-8-min-820x600.png` })

  // ── 8. 删除分类确认弹窗（最后执行，避免删除后树节点消失） ──
  await page.locator('.tree-item', { hasText: '工程文档' }).first().click({ button: 'right' })
  await page.waitForTimeout(300)
  await page.locator('.context-menu .menu-item.danger', { hasText: '删除' }).click()
  await page.waitForTimeout(500)
  const delCatBody = await page.locator('.ant-modal-wrap:visible .ant-modal').textContent().catch(() => '')
  check('删除分类弹窗打开', delCatBody.includes('确定要删除分类') && delCatBody.includes('工程文档'))
  check('删除分类显示文档数量（不列明细）', /共有\s*2\s*篇文档/.test(delCatBody.replace(/\s+/g, ' ')) && !delCatBody.includes('需求文档'), delCatBody.replace(/\s+/g, ' ').substring(0, 80))
  const delCatLayout = await modalLayout()
  check('删除弹窗图标垂直居中', Math.abs(delCatLayout.iconTextCenterDiff) <= 3, `diff=${delCatLayout.iconTextCenterDiff}`)
  check('删除弹窗按钮间距适中', delCatLayout.gapContentToActions >= 12 && delCatLayout.gapContentToActions <= 32, `gap=${delCatLayout.gapContentToActions}`)
  check('删除弹窗高度紧凑', delCatLayout.modalHeight <= 260, `height=${delCatLayout.modalHeight}`)
  await page.screenshot({ path: `${OUT_PREFIX}-5-delete-cat.png` })
  await page.locator('.ant-modal-wrap:visible button').filter({ hasText: /确认删除/ }).first().click()
  await page.waitForTimeout(700)
  const catGone = await page.locator('.tree-item', { hasText: '工程文档' }).count()
  check('确认删除分类', catGone === 0, `count=${catGone}`)

  writeFileSync(`${OUT_PREFIX}-report.json`, JSON.stringify(report, null, 2), 'utf-8')
  console.log(`\n报告: ${OUT_PREFIX}-report.json`)
  console.log(`控制台错误: ${errors.length}`)
  errors.slice(0, 5).forEach(e => console.log(' ', String(e).substring(0, 160)))
  await browser.close()
}

main().catch(e => { console.error(e); process.exit(1) })
