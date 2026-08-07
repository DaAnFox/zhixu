/**
 * 项目右键菜单 + 重命名/关闭/删除确认弹窗验证（PRD 交互原型）
 * 验证点：
 *   1. 项目行右键弹出菜单（重命名/关闭/分隔线/删除）
 *   2. 重命名弹窗：打开聚焦、回车保存、侧边栏同步
 *   3. 关闭确认弹窗：文案正确、图标垂直居中、确认后项目移入已关闭
 *   4. 删除确认弹窗：仅显示任务数量（不含任务列表）、可取消
 *   5. 点击外部关闭右键菜单
 *   6. 最小窗口 820×600 下不溢出
 * 前置：devserver 已启动（127.0.0.1:17321）；浏览器使用本机 Edge
 */
import { chromium } from 'playwright'
import { writeFileSync } from 'fs'

const BASE = 'http://127.0.0.1:17321/#/projects'
const OUT_PREFIX = 'verify-project-context-menu'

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

  // ── 准备数据 ──
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  await page.evaluate(() => localStorage.removeItem('zhixu-mock-data'))
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1200)

  await page.evaluate(async () => {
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
    const p = await api('POST', '/api/projects', {name: '官网改版'})
    const p2 = await api('POST', '/api/projects', {name: '数据中台迁移'})
    await api('POST', '/api/tasks', {projectId: p.id, name: '完成首页视觉稿'})
    await api('POST', '/api/tasks', {projectId: p.id, name: '响应式适配检查'})
    await api('POST', '/api/tasks', {projectId: p2.id, name: '旧库数据清洗'})
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1500)

  const projectItem = page.locator('.project-item', { hasText: '官网改版' })
  check('侧边栏项目存在', await projectItem.count() === 1)

  // ── 1. 右键菜单 ──
  await projectItem.click({ button: 'right' })
  await page.waitForTimeout(400)
  const menuText = await page.locator('.project-context-menu').textContent().catch(() => null)
  const menuItems = await page.locator('.project-context-menu .action-item').allTextContents()
  check('右键菜单出现', !!menuText, menuText?.trim().replace(/\s+/g, ' '))
  check('菜单项为 重命名/关闭/删除', JSON.stringify(menuItems) === JSON.stringify(['重命名', '关闭', '删除']), menuItems.join('|'))
  check('删除项为红色', await page.locator('.project-context-menu .action-item.danger').count() === 1)
  await page.screenshot({ path: `${OUT_PREFIX}-1-context-menu.png` })

  // ── 2. 重命名弹窗 ──
  await page.locator('.project-context-menu .action-item', { hasText: '重命名' }).click()
  await page.waitForTimeout(500)
  const renameTitle = await page.locator('.ant-modal:visible .ant-modal-title').textContent().catch(() => null)
  check('重命名弹窗打开', renameTitle === '重命名项目', renameTitle || '')
  const renameInput = page.locator('.ant-modal:visible .rename-input')
  const inputVal = await renameInput.inputValue().catch(() => '')
  const focused = await renameInput.evaluate(el => document.activeElement === el).catch(() => false)
  check('输入框预填项目名且聚焦', inputVal === '官网改版' && focused, `val=${inputVal} focused=${focused}`)
  const renameLayout = await page.evaluate(() => {
    const wrap = [...document.querySelectorAll('.ant-modal-wrap')].find(w => getComputedStyle(w).display !== 'none')
    const modal = wrap?.querySelector('.ant-modal')
    if (!modal) return { error: 'NO_MODAL' }
    const label = modal.querySelector('.rename-label')
    const input = modal.querySelector('.rename-input')
    const actions = modal.querySelector('.modal-actions')
    if (!label || !input || !actions) return { error: 'MISSING' }
    const r = (el) => el.getBoundingClientRect()
    return {
      labelToInput: Math.round(r(input).top - r(label).bottom),
      inputToActions: Math.round(r(actions).top - r(input).bottom),
      modalHeight: Math.round(r(modal).height),
    }
  })
  check('重命名弹窗布局紧凑', renameLayout.labelToInput >= 6 && renameLayout.labelToInput <= 16 && renameLayout.inputToActions >= 12 && renameLayout.inputToActions <= 32,
    `label-input=${renameLayout.labelToInput} input-actions=${renameLayout.inputToActions} height=${renameLayout.modalHeight}`)
  await renameInput.fill('官网改版 V2')
  await renameInput.press('Enter')
  await page.waitForTimeout(600)
  const renamed = await page.locator('.project-item', { hasText: '官网改版 V2' }).count()
  const modalGone = await page.locator('.ant-modal-wrap:visible').count()
  check('回车确认并同步侧边栏', renamed === 1 && modalGone === 0, `renamed=${renamed} modals=${modalGone}`)
  await page.screenshot({ path: `${OUT_PREFIX}-2-rename.png` })

  // ── 3. 关闭确认弹窗 ──
  const renamedItem = page.locator('.project-item', { hasText: '官网改版 V2' })
  await renamedItem.click({ button: 'right' })
  await page.waitForTimeout(300)
  await page.locator('.project-context-menu .action-item', { hasText: '关闭' }).click()
  await page.waitForTimeout(500)
  const closeBody = await page.locator('.ant-modal:visible').textContent().catch(() => '')
  check('关闭确认弹窗打开', closeBody.includes('确定要关闭项目') && closeBody.includes('官网改版 V2'), closeBody.replace(/\s+/g, ' ').substring(0, 80))
  check('关闭说明含数据保留', closeBody.includes('任务数据仍会保留'))
  const closeLayout = await page.evaluate(() => {
    const wrap = [...document.querySelectorAll('.ant-modal-wrap')].find(w => getComputedStyle(w).display !== 'none')
    const modal = wrap?.querySelector('.ant-modal')
    if (!modal) return { error: 'NO_MODAL' }
    const content = modal.querySelector('.confirm-content')
    const icon = modal.querySelector('.confirm-icon-wrap')
    const text = modal.querySelector('.confirm-content > div:last-child')
    const actions = modal.querySelector('.modal-actions')
    if (!content || !icon || !text || !actions) return { error: 'MISSING' }
    const r = (el) => el.getBoundingClientRect()
    const iconCenter = r(icon).top + r(icon).height / 2
    const textCenter = r(text).top + r(text).height / 2
    const gap = Math.round(r(actions).top - r(text).bottom)
    return {
      iconTextCenterDiff: Math.round(iconCenter - textCenter),
      gapContentToActions: gap,
    }
  })
  check('关闭弹窗图标垂直居中', Math.abs(closeLayout.iconTextCenterDiff) <= 3, `diff=${closeLayout.iconTextCenterDiff}`)
  check('关闭弹窗按钮区间距适中', closeLayout.gapContentToActions >= 12 && closeLayout.gapContentToActions <= 32, `gap=${closeLayout.gapContentToActions}`)
  await page.screenshot({ path: `${OUT_PREFIX}-3-close-confirm.png` })
  await page.locator('.ant-modal:visible button').filter({ hasText: /确认关闭/ }).click()
  await page.waitForTimeout(700)
  const sideCount = await page.locator('.project-item').count()
  check('确认后项目从侧边栏消失', sideCount === 1, `sideProjects=${sideCount}`)

  // 项目管理弹窗中显示已关闭
  await page.locator('.section-header .btn-icon').click()
  await page.waitForTimeout(500)
  const pmText = await page.locator('.ant-modal:visible').textContent().catch(() => '')
  check('项目管理弹窗含已关闭项目', pmText.includes('已关闭') && pmText.includes('官网改版 V2'))
  await page.keyboard.press('Escape')
  await page.waitForTimeout(500)

  // ── 4. 删除确认弹窗（新建项目测试） ──
  const p2Item = page.locator('.project-item', { hasText: '数据中台迁移' })
  await p2Item.click({ button: 'right' })
  await page.waitForTimeout(300)
  await page.locator('.project-context-menu .action-item', { hasText: '删除' }).click()
  await page.waitForTimeout(500)
  const delBody = await page.locator('.ant-modal:visible').textContent().catch(() => '')
  check('删除确认弹窗打开', delBody.includes('确定要删除项目') && delBody.includes('数据中台迁移'))
  check('删除弹窗仅显示任务数量', delBody.includes('1 个任务') && !delBody.includes('旧库数据清洗'), delBody.replace(/\s+/g, ' ').substring(0, 60))
  const delLayout = await page.evaluate(() => {
    const wrap = [...document.querySelectorAll('.ant-modal-wrap')].find(w => getComputedStyle(w).display !== 'none')
    const modal = wrap?.querySelector('.ant-modal')
    if (!modal) return { error: 'NO_MODAL' }
    const content = modal.querySelector('.confirm-content')
    const icon = modal.querySelector('.confirm-icon-wrap')
    const text = modal.querySelector('.confirm-content > div:last-child')
    const actions = modal.querySelector('.modal-actions')
    if (!content || !icon || !text || !actions) return { error: 'MISSING' }
    const r = (el) => el.getBoundingClientRect()
    const iconCenter = r(icon).top + r(icon).height / 2
    const textCenter = r(text).top + r(text).height / 2
    return {
      iconTextCenterDiff: Math.round(iconCenter - textCenter),
      modalHeight: Math.round(r(modal).height),
      listPresent: !!modal.querySelector('.confirm-task-list'),
    }
  })
  check('删除弹窗图标垂直居中', Math.abs(delLayout.iconTextCenterDiff) <= 3, `diff=${delLayout.iconTextCenterDiff}`)
  check('删除弹窗无任务列表', !delLayout.listPresent)
  check('删除弹窗高度紧凑', delLayout.modalHeight <= 260, `height=${delLayout.modalHeight}`)
  await page.screenshot({ path: `${OUT_PREFIX}-4-delete-confirm.png` })
  const cancelBtn = page.locator('.ant-modal:visible button').filter({ hasText: /取\s*消/ }).first()
  if (await cancelBtn.count()) await cancelBtn.click()
  await page.waitForTimeout(600)
  const delGone = await page.locator('.ant-modal-wrap:visible').count()
  check('删除确认可取消', delGone === 0, `modals=${delGone}`)

  // ── 5. 点击外部关闭右键菜单 ──
  await p2Item.click({ button: 'right' })
  await page.waitForTimeout(300)
  await page.locator('.task-header').click()
  await page.waitForTimeout(300)
  const menuClosed = await page.locator('.project-context-menu').isVisible().catch(() => false)
  check('点击外部关闭右键菜单', !menuClosed)

  // ── 6. 最小窗口 820×600 ──
  await page.setViewportSize({ width: 820, height: 600 })
  await page.waitForTimeout(300)
  await p2Item.click({ button: 'right' })
  await page.waitForTimeout(400)
  const overflow = await page.evaluate(() => {
    const menu = document.querySelector('.project-context-menu')
    if (!menu) return { error: 'NO_MENU' }
    const r = menu.getBoundingClientRect()
    return {
      left: Math.round(r.left), right: Math.round(r.right),
      top: Math.round(r.top), bottom: Math.round(r.bottom),
      viewport: { w: window.innerWidth, h: window.innerHeight },
    }
  })
  check('820×600 下菜单不越界', !overflow.error && overflow.left >= 0 && overflow.right <= overflow.viewport.w && overflow.top >= 0 && overflow.bottom <= overflow.viewport.h,
    overflow.error || `menu=${overflow.left},${overflow.top}-${overflow.right},${overflow.bottom} vp=${overflow.viewport.w}x${overflow.viewport.h}`)
  await page.screenshot({ path: `${OUT_PREFIX}-5-min-820x600.png` })

  writeFileSync(`${OUT_PREFIX}-report.json`, JSON.stringify(report, null, 2), 'utf-8')
  console.log(`\n报告: ${OUT_PREFIX}-report.json`)
  console.log(`控制台错误: ${errors.length}`)
  errors.slice(0, 5).forEach(e => console.log(' ', String(e).substring(0, 160)))
  await browser.close()
}

main().catch(e => { console.error(e); process.exit(1) })
