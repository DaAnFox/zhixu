/**
 * 表格插入实测 v3：先聚焦编辑区，再点击"更多"找到表格按钮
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
  if (await docItem.count() > 0) {
    await docItem.click()
    console.log('已点击第一个文档')
  }
  await page.waitForTimeout(4000)

  // 1. 点击编辑区内容区域，让编辑器获得焦点
  await page.evaluate(() => {
    const engine = document.querySelector('.ne-engine')
    if (engine) {
      engine.scrollIntoView({ block: 'center' })
      engine.click()
      const evt = new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window })
      engine.dispatchEvent(evt)
    }
  })
  await page.waitForTimeout(1000)

  // 2. 重新检查按钮状态
  const btnInfo = await page.evaluate(() => {
    const bar = document.querySelector('.ne-ui-toolbar')
    if (!bar) return []
    return Array.from(bar.querySelectorAll('button, [role="button"]'))
      .map((b, i) => ({
        i,
        title: (b.getAttribute('title') || b.getAttribute('aria-label') || b.textContent?.trim() || '').slice(0, 30),
        cls: b.className.toString().slice(0, 80),
        disabled: b.disabled || b.getAttribute('aria-disabled') === 'true',
      }))
  })
  console.log('聚焦后工具栏按钮:')
  btnInfo.forEach(b => console.log(`  [${b.i}] title="${b.title}" cls=${b.cls} disabled=${b.disabled}`))

  // 3. 点击"更多"按钮（last，disabled=false）
  const moreBtn = page.locator('.ne-ui-toolbar button, .ne-ui-toolbar [role="button"]').last()
  await moreBtn.click()
  await page.waitForTimeout(1200)
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/table-diag-8-more.png' })

  // 4. 查找弹出菜单里的表格按钮
  const menuBtns = await page.evaluate(() => {
    // 找 popover/dropdown 里的按钮
    const candidates = Array.from(document.querySelectorAll('.ant-dropdown, [class*="dropdown-menu"], [class*="popover"], [class*="menu"]'))
      .filter(el => {
        const r = el.getBoundingClientRect()
        return r.width > 0 && r.height > 0
      })
    const btns = []
    candidates.forEach((el) => {
      el.querySelectorAll('button, [role="menuitem"], [class*="menu-item"], li').forEach((b) => {
        const txt = (b.textContent || '').trim().slice(0, 20)
        const cls = b.className?.toString?.().slice(0, 60) || ''
        btns.push({ txt, cls })
      })
    })
    return btns.slice(0, 60)
  })
  console.log('弹出菜单元素:')
  menuBtns.forEach((b, i) => console.log(`  [${i}] "${b.txt}" ${b.cls}`))

  // 5. 如果找到"表格"，点击
  const tableMenuIdx = menuBtns.findIndex(b => /表格/.test(b.txt))
  console.log('菜单中表格按钮索引:', tableMenuIdx)
  if (tableMenuIdx >= 0) {
    const candidates = await page.evaluate(() => {
      const all = Array.from(document.querySelectorAll('.ant-dropdown, [class*="dropdown-menu"], [class*="popover"], [class*="menu"]'))
        .filter(el => el.getBoundingClientRect().width > 0)
      const targets = []
      all.forEach((el) => {
        el.querySelectorAll('button, [role="menuitem"], [class*="menu-item"], li').forEach((b) => {
          if (/表格/.test((b.textContent || '').trim())) targets.push(b)
        })
      })
      return targets.length
    })
    if (candidates > 0) {
      await page.evaluate(() => {
        const all = Array.from(document.querySelectorAll('.ant-dropdown, [class*="dropdown-menu"], [class*="popover"], [class*="menu"]'))
          .filter(el => el.getBoundingClientRect().width > 0)
        let target = null
        all.forEach((el) => {
          el.querySelectorAll('button, [role="menuitem"], [class*="menu-item"], li').forEach((b) => {
            if (/表格/.test((b.textContent || '').trim()) && !target) target = b
          })
        })
        if (target) target.click()
      })
      console.log('已点击菜单中的表格按钮')
      await page.waitForTimeout(1500)
    }
  }

  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/table-diag-9-inserted.png' })

  // 6. 测量表格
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
        return {
          i, tag: t.tagName.toLowerCase(),
          cls: t.className.toString().slice(0, 50),
          w: Math.round(r.width), x: Math.round(r.left), right: Math.round(r.right),
          wrapRect: getRect(wrapEl), boxRect: getRect(boxEl),
          inlineWidth: t.getAttribute('width'), styleWidth: t.style.width,
          colgroupCols: t.querySelectorAll('colgroup col').length,
        }
      })
    const overflowCheck = {
      wrapScrollW: wrap ? wrap.scrollWidth : null,
      wrapClientW: wrap ? wrap.clientWidth : null,
      bodyScrollW: document.body.scrollWidth,
      bodyClientW: document.body.clientWidth,
    }
    return { engine: getRect(engine), wrap: getRect(wrap), viewportW: window.innerWidth, tables, overflowCheck, hasTableWrap: !!document.querySelector('.ne-engine ne-table-wrap') }
  })
  console.log('表格实测:', JSON.stringify(measure, null, 2))

  await browser.close()
}

main().catch((e) => {
  console.error('脚本失败:', e)
  process.exit(1)
})
