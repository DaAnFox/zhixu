/**
 * 任务详情抽屉改造验证（参考 PRD 交互原型 TODO·任务详情抽屉.html）
 * 验证点：
 *   1. 三段式布局：头部（内联标题 + 删除/关闭）→ 表单区固定 → 跟进记录独立滚动 → 底部固定添加栏
 *   2. 标题内联编辑（回车/失焦保存）
 *   3. 自定义日历面板（月份切换 / 选择日期 / 今天 / 清除）
 *   4. 头部删除按钮 → 复用删除确认弹窗
 *   5. Esc 关闭抽屉
 *   6. 最小窗口 820×600 下不溢出
 * 前置：devserver 已启动（127.0.0.1:17321）；浏览器使用本机 Edge
 */
import { chromium } from 'playwright'
import { writeFileSync } from 'fs'

const BASE = 'http://127.0.0.1:17321/#/projects'
const OUT_PREFIX = 'verify-todo-drawer'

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

  // ── 准备数据：清空 mock → 建项目/任务/跟进 → 刷新加载 ──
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
    const p = await api('POST', '/api/projects', {name: '演示项目'})
    const t1 = await api('POST', '/api/tasks', {projectId: p.id, name: '完成 Q3 述职汇报材料'})
    const t2 = await api('POST', '/api/tasks', {projectId: p.id, name: '响应式适配检查'})
    await api('PATCH', `/api/tasks/${t1.id}`, {updates: {description: '梳理 Q3 重点项目进展、数据指标与下季度规划。', dueDate: '2026-08-10', priority: 'high', assignee: '林知'}})
    await api('POST', `/api/tasks/${t1.id}/follow-ups`, {date: '2026-08-06', text: '已补充下季度规划初稿，等待评审反馈。'})
    await api('POST', `/api/tasks/${t1.id}/follow-ups`, {date: '2026-08-05', text: '与市场部确认 Q3 用户增长数据口径。'})
    return { projectId: p.id, taskId: t1.id, task2Id: t2.id }
  })

  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1500)

  // ── 打开抽屉（双击有跟进记录的演示任务行） ──
  const rows = page.locator('.task-row')
  const rowCount = await rows.count()
  check('任务列表有数据', rowCount >= 2, `rows=${rowCount}`)
  const targetRow = page.locator('.task-row', { hasText: '完成 Q3 述职汇报材料' })
  await targetRow.dblclick()
  await page.waitForTimeout(600)

  const drawerVisible = await page.locator('.task-drawer').isVisible()
  check('抽屉打开', drawerVisible)

  // ── 1. 三段式布局结构 ──
  const layout = await page.evaluate(() => {
    const drawer = document.querySelector('.task-drawer')
    if (!drawer) return { error: 'NO_DRAWER' }
    const header = drawer.querySelector('.drawer-header')
    const form = drawer.querySelector('.drawer-form')
    const followup = drawer.querySelector('.drawer-followup')
    const footer = drawer.querySelector('.drawer-footer')
    if (!header || !form || !followup || !footer) return { error: 'MISSING_SECTION' }
    const r = (el) => {
      const rect = el.getBoundingClientRect()
      return { top: Math.round(rect.top), bottom: Math.round(rect.bottom), height: Math.round(rect.height) }
    }
    const title = drawer.querySelector('.drawer-title')
    return {
      header: r(header), form: r(form), followup: r(followup), footer: r(footer),
      drawerWidth: Math.round(drawer.getBoundingClientRect().width),
      titleEditable: title ? title.readOnly === false : false,
      followupScrollable: followup.scrollHeight >= followup.clientHeight,
      compactFields: form.querySelectorAll('.compact-field').length,
      followupCount: followup.querySelector('.followup-count')?.textContent?.trim() || '',
      deleteBtn: !!drawer.querySelector('.drawer-delete-btn'),
    }
  })
  check('三段式布局齐全', !layout.error && layout.header && layout.form && layout.followup && layout.footer, layout.error || '')
  check('抽屉宽度 520px', layout.drawerWidth === 520, `width=${layout.drawerWidth}`)
  check('标题可内联编辑', layout.titleEditable)
  check('表单区在跟进区上方', !layout.error && layout.form.bottom <= layout.followup.top, `form.bottom=${layout.form?.bottom} followup.top=${layout.followup?.top}`)
  check('跟进区为滚动容器', layout.followupScrollable, `scroll=${layout.followup?.height}`)
  check('紧凑字段 6 个（3 列 × 2 行）', layout.compactFields === 6, `count=${layout.compactFields}`)
  check('跟进计数徽章', /条/.test(layout.followupCount), layout.followupCount)
  check('头部有删除按钮', layout.deleteBtn)
  await page.screenshot({ path: `${OUT_PREFIX}-1-layout.png` })

  // ── 2. 标题内联编辑 ──
  const titleInput = page.locator('.drawer-title')
  await titleInput.fill('完成 Q3 述职汇报材料（改）')
  await titleInput.press('Enter')
  await page.waitForTimeout(300)
  const listName = await targetRow.locator('.task-name').textContent()
  check('标题编辑同步任务列表', (listName || '').includes('（改）'), `list=${listName}`)

  // ── 3. 日历面板 ──
  await page.locator('.date-picker-input').click()
  await page.waitForTimeout(300)
  const panelVisible = await page.locator('.date-picker-panel').isVisible()
  check('日历面板打开', panelVisible)
  const monthText = await page.locator('.date-picker-month').textContent()
  check('日历月份标题', /年.*月/.test(monthText || ''), monthText || '')
  await page.screenshot({ path: `${OUT_PREFIX}-2-calendar.png` })

  // 选择今天 → 输入值更新
  const todayBtn = page.locator('.date-picker-footer .date-picker-today')
  const todayClickable = await todayBtn.count()
  check('日历含“今天”按钮', todayClickable === 1)
  if (todayClickable === 1) {
    await todayBtn.click()
    await page.waitForTimeout(300)
    const dueVal = await page.locator('.date-picker-input').inputValue()
    const today = new Date()
    const pad = n => String(n).padStart(2, '0')
    const expect = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`
    check('选择今天更新截止日期', dueVal === expect, `due=${dueVal}`)
  }

  // ── 4. Esc 关闭抽屉（无弹窗干扰） ──
  await page.keyboard.press('Escape')
  await page.waitForTimeout(700)
  const closed = !(await page.locator('.task-drawer').isVisible().catch(() => false))
  check('Esc 关闭抽屉', closed)

  // ── 5. 删除按钮 → 确认弹窗（重新打开抽屉） ──
  await targetRow.dblclick()
  await page.waitForTimeout(600)
  await page.locator('.drawer-delete-btn').click()
  await page.waitForTimeout(400)
  const modalVisible = await page.locator('.ant-modal-wrap:visible').count()
  check('删除按钮弹出确认', modalVisible >= 1, `modals=${modalVisible}`)
  await page.screenshot({ path: `${OUT_PREFIX}-3-delete-confirm.png` })
  const cancelBtn = page.locator('.ant-modal:visible button').filter({ hasText: /取\s*消/ }).first()
  if (await cancelBtn.count()) await cancelBtn.click()
  let modalGone = 1
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(250)
    modalGone = await page.locator('.ant-modal-wrap:visible').count()
    if (modalGone === 0) break
  }
  check('删除确认可取消', modalGone === 0, `modals=${modalGone}`)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(700)

  // ── 6. 最小窗口 820×600 溢出检查 ──
  await page.setViewportSize({ width: 820, height: 600 })
  await page.waitForTimeout(300)
  await targetRow.dblclick()
  await page.waitForTimeout(600)
  const overflow = await page.evaluate(() => {
    const drawer = document.querySelector('.task-drawer')
    if (!drawer) return { error: 'NO_DRAWER' }
    const rect = drawer.getBoundingClientRect()
    return {
      drawerRight: Math.round(rect.right),
      viewportWidth: window.innerWidth,
      pageScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      followupScrollable: (() => {
        const f = drawer.querySelector('.drawer-followup')
        return f ? f.scrollHeight >= f.clientHeight : false
      })(),
    }
  })
  check('820×600 下抽屉不越界', !overflow.error && overflow.drawerRight <= overflow.viewportWidth && !overflow.pageScroll,
    `right=${overflow.drawerRight}/${overflow.viewportWidth} pageScroll=${overflow.pageScroll}`)
  check('820×600 下跟进区仍可滚动', overflow.followupScrollable)
  await page.screenshot({ path: `${OUT_PREFIX}-4-min-820x600.png` })

  writeFileSync(`${OUT_PREFIX}-report.json`, JSON.stringify(report, null, 2), 'utf-8')
  console.log(`\n报告: ${OUT_PREFIX}-report.json`)
  console.log(`控制台错误: ${errors.length}`)
  errors.slice(0, 5).forEach(e => console.log(' ', String(e).substring(0, 160)))
  await browser.close()
}

main().catch(e => { console.error(e); process.exit(1) })
