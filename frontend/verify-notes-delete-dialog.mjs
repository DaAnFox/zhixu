/**
 * 日志模块右键删除确认弹窗验证（zhixu-modal 全局统一样式）
 * 验证点：
 *   1. 日志节点右键菜单出现（删除日志，红色）
 *   2. 点击删除 → AntD zhixu-modal 弹窗打开
 *   3. 弹窗布局：图标垂直居中、按钮区间距适中、高度紧凑
 *   4. 取消可关闭、确认可删除
 *   5. 最小窗口 820×600 菜单不越界
 * 前置：devserver 已启动（127.0.0.1:17321）；浏览器使用本机 Edge
 */
import { chromium } from 'playwright'
import { writeFileSync } from 'fs'

const BASE = 'http://127.0.0.1:17321/#/notes'
const OUT_PREFIX = 'verify-notes-delete-dialog'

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

  const today = new Date().toISOString().slice(0, 10)

  // ── 准备数据 ──
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  await page.evaluate(() => localStorage.removeItem('zhixu-mock-data'))
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1200)

  const nbId = await page.evaluate(async (date) => {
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
    const nbs = await api('GET', '/api/notebooks')
    const nb = (nbs || []).find(n => n.name === '工作') || await api('POST', '/api/notebooks', {name: '工作'})
    const d = await api('POST', '/api/diaries', {notebookId: nb.id, date, title: '今日记录'})
    await api('PATCH', `/api/diaries/${d.id}`, {updates: {content: '<p>今日记录正文</p>'}})
    return nb.id
  }, today)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1500)

  // 展开年份/月份
  const yearRow = page.locator('.tree-row.lvl-0').first()
  check('日期树年份存在', await yearRow.count() === 1)

  const diaryRow = page.locator('.tree-row.lvl-2').first()
  check('日记节点存在', await diaryRow.count() === 1)

  // ── 1. 右键菜单 ──
  await diaryRow.click({ button: 'right' })
  await page.waitForTimeout(400)
  const menuItems = (await page.locator('.diary-context-menu .context-item').allTextContents()).map(s => s.trim())
  check('右键菜单含删除日志', JSON.stringify(menuItems) === JSON.stringify(['删除日志']), menuItems.join('|'))
  check('删除项为红色', await page.locator('.diary-context-menu .context-item.danger').count() === 1)
  const menuMinW = await page.evaluate(() => {
    const m = document.querySelector('.diary-context-menu')
    return m ? getComputedStyle(m).minWidth : null
  })
  check('菜单样式对齐（min-width 160）', menuMinW === '160px', `minW=${menuMinW}`)
  await page.screenshot({ path: `${OUT_PREFIX}-1-context-menu.png` })

  // ── 2. 点击删除 → zhixu-modal 弹窗 ──
  await page.locator('.diary-context-menu .context-item.danger').click()
  await page.waitForTimeout(600)
  const modal = page.locator('.ant-modal-wrap:visible .ant-modal')
  const modalTitle = await page.locator('.ant-modal-wrap:visible .ant-modal-title').textContent().catch(() => null)
  check('删除确认弹窗打开', modalTitle === '删除日志', modalTitle || '')
  const wrapHasClass = await page.evaluate(() => {
    const wrap = [...document.querySelectorAll('.ant-modal-wrap')].find(w => getComputedStyle(w).display !== 'none')
    return wrap?.classList.contains('zhixu-modal') || false
  })
  check('弹窗使用 zhixu-modal 统一样式', wrapHasClass)
  const body = await page.locator('.ant-modal-wrap:visible .ant-modal').textContent().catch(() => '')
  check('弹窗文案正确', body.includes('确定删除') && body.includes(today) && body.includes('删除后不可恢复'), body.replace(/\s+/g, ' ').substring(0, 70))

  // ── 3. 布局断言 ──
  const layout = await page.evaluate(() => {
    const wrap = [...document.querySelectorAll('.ant-modal-wrap')].find(w => getComputedStyle(w).display !== 'none')
    const modal = wrap?.querySelector('.ant-modal')
    if (!modal) return { error: 'NO_MODAL' }
    const icon = modal.querySelector('.confirm-icon-wrap')
    const text = modal.querySelector('.confirm-content > div:last-child')
    const actions = modal.querySelector('.modal-actions')
    if (!icon || !text || !actions) return { error: 'MISSING' }
    const r = (el) => el.getBoundingClientRect()
    const iconCenter = r(icon).top + r(icon).height / 2
    const textCenter = r(text).top + r(text).height / 2
    return {
      iconTextCenterDiff: Math.round(iconCenter - textCenter),
      gapContentToActions: Math.round(r(actions).top - r(text).bottom),
      modalHeight: Math.round(r(modal).height),
    }
  })
  check('图标垂直居中', Math.abs(layout.iconTextCenterDiff) <= 3, `diff=${layout.iconTextCenterDiff}`)
  check('按钮区间距适中', layout.gapContentToActions >= 12 && layout.gapContentToActions <= 32, `gap=${layout.gapContentToActions}`)
  check('弹窗高度紧凑', layout.modalHeight <= 260, `height=${layout.modalHeight}`)
  await page.screenshot({ path: `${OUT_PREFIX}-2-delete-dialog.png` })

  // ── 4. 取消 / 确认 ──
  const cancelBtn = page.locator('.ant-modal-wrap:visible button').filter({ hasText: /取\s*消/ }).first()
  if (await cancelBtn.count()) await cancelBtn.click()
  await page.waitForTimeout(600)
  const stillThere = await page.locator('.tree-row.lvl-2').count()
  check('取消后日记保留', stillThere === 1, `count=${stillThere}`)

  await diaryRow.click({ button: 'right' })
  await page.waitForTimeout(300)
  await page.locator('.diary-context-menu .context-item.danger').click()
  await page.waitForTimeout(500)
  await page.locator('.ant-modal-wrap:visible button').filter({ hasText: /确认删除/ }).first().click()
  await page.waitForTimeout(800)
  const gone = await page.locator('.tree-row.lvl-2').count()
  check('确认后日记删除', gone === 0, `count=${gone}`)

  // ── 5. 最小窗口 820×600 菜单不越界 ──
  await page.evaluate(async ({date, nbId}) => {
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
    const d = await api('POST', '/api/diaries', {notebookId: nbId, date, title: '再建一篇'})
    await api('PATCH', `/api/diaries/${d.id}`, {updates: {content: '<p>再建一篇正文</p>'}})
  }, {date: today, nbId})
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1500)
  await page.setViewportSize({ width: 820, height: 600 })
  await page.waitForTimeout(300)
  await page.locator('.tree-row.lvl-2').first().click({ button: 'right' })
  await page.waitForTimeout(400)
  const ovf = await page.evaluate(() => {
    const m = document.querySelector('.diary-context-menu')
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
  await page.screenshot({ path: `${OUT_PREFIX}-3-min-820x600.png` })

  writeFileSync(`${OUT_PREFIX}-report.json`, JSON.stringify(report, null, 2), 'utf-8')
  console.log(`\n报告: ${OUT_PREFIX}-report.json`)
  console.log(`控制台错误: ${errors.length}`)
  errors.slice(0, 5).forEach(e => console.log(' ', String(e).substring(0, 160)))
  await browser.close()
}

main().catch(e => { console.error(e); process.exit(1) })
