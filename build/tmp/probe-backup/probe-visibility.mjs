/**
 * 行控制器可见性精测：检查祖先 overflow 链，判断视觉裁剪
 * 实验A: 当前修复（wrap overflow auto）
 * 实验B: 完全回归原生（wrap visible, inner scroll, table 750）
 * 实验C: 部分回归（wrap visible, inner scroll, table 约束 688）
 */
import { chromium } from 'playwright'

const VIEWPORT = { width: 1440, height: 900 }
const TABLE_HTML = `<table><tbody><tr><td>单元格1</td><td>单元格2</td><td>单元格3</td></tr><tr><td>数据A</td><td>数据B</td><td>数据C</td></tr></tbody></table>`

const NATIVE_RESTORE = `
html body .editor-layout .ne-engine ne-table-wrap { overflow-x: visible !important; }
html body .editor-layout .ne-engine ne-table-inner-wrap { overflow-x: scroll !important; width: auto !important; max-width: none !important; }
html body .editor-layout .ne-engine ne-table-box { display: inline-block !important; width: auto !important; max-width: none !important; overflow: visible !important; }
html body .editor-layout .ne-engine table.ne-table { width: 750px !important; max-width: none !important; }
`

const PARTIAL_RESTORE = `
html body .editor-layout .ne-engine ne-table-wrap { overflow-x: visible !important; }
html body .editor-layout .ne-engine ne-table-inner-wrap { overflow-x: scroll !important; width: auto !important; max-width: none !important; }
html body .editor-layout .ne-engine ne-table-box { display: block !important; width: 100% !important; overflow: hidden !important; }
html body .editor-layout .ne-engine table.ne-table { width: auto !important; max-width: 100% !important; }
`

async function openEditor(page) {
  await page.goto('http://localhost:5199/#/knowledge', { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForTimeout(5000)
  const docItem = page.locator('.doc-item').first()
  if (await docItem.count() > 0) await docItem.click()
  await page.waitForTimeout(4000)
}

async function injectTable(page, html) {
  return page.evaluate((h) => {
    const findYuque = () => {
      const visited = new Set()
      const queue = [document.querySelector('.editor-scroll-wrap')]
      while (queue.length) {
        const el = queue.shift()
        if (!el || visited.has(el)) continue
        visited.add(el)
        let inst = el.__vueParentComponent
        let guard = 0
        while (inst && guard < 30) {
          const type = inst.type || {}
          const name = type.name || type.__name || ''
          if (name === 'YuqueRichText') return inst
          inst = inst.parent
          guard++
        }
        for (const child of el.children || []) queue.push(child)
      }
      return null
    }
    const inst = findYuque()
    if (inst && inst.exposed && typeof inst.exposed.appendContent === 'function') {
      inst.exposed.appendContent(h, true)
      return true
    }
    return false
  }, html)
}

async function applyProbe(page, css) {
  await page.evaluate((css) => {
    const old = document.getElementById('probe-restore')
    if (old) old.remove()
    const style = document.createElement('style')
    style.id = 'probe-restore'
    style.textContent = css
    document.head.appendChild(style)
  }, css)
  await page.waitForTimeout(400)
}

async function main() {
  const browser = await chromium.launch({ headless: true })
  const experiments = [
    { name: 'A当前修复', css: '' },
    { name: 'B完全回归原生', css: NATIVE_RESTORE },
    { name: 'C部分回归', css: PARTIAL_RESTORE },
  ]
  for (const exp of experiments) {
    const page = await browser.newPage({ viewport: VIEWPORT })
    await openEditor(page)
    await applyProbe(page, exp.css)
    await injectTable(page, TABLE_HTML)
    await page.waitForTimeout(2500)

    // 点击聚焦
    await page.locator('.ne-engine table.ne-table td').first().click()
    await page.waitForTimeout(1000)

    const result = await page.evaluate(() => {
      const rowCtrl = document.querySelector('.ne-engine .ne-ui-table-row-controller')
      const wrap = document.querySelector('.ne-engine ne-table-wrap')
      const rc = rowCtrl.getBoundingClientRect()
      const rw = wrap.getBoundingClientRect()

      // 检查行控制器祖先链的 overflow（判断视觉裁剪）
      const overflowChain = []
      let el = rowCtrl.parentElement
      let depth = 0
      while (el && depth < 8) {
        const cs = getComputedStyle(el)
        overflowChain.push({ tag: el.tagName.toLowerCase(), ox: cs.overflowX, oy: cs.overflowY, cls: (el.className || '').toString().slice(0, 30) })
        el = el.parentElement
        depth++
      }
      // 视觉可见性：如果行控制器在 wrap 外且祖先有裁剪 overflow → 被裁剪
      const rcLeft = rc.left
      const wrapLeft = rw.left
      const wrapCrops = getComputedStyle(wrap).overflowX !== 'visible' && getComputedStyle(wrap).overflowX !== 'clip'
      const visuallyClipped = wrapCrops && rcLeft < wrapLeft

      // 检查 hover 边框变化（原生 hover 抖动）
      const td = document.querySelector('.ne-engine table.ne-table td')
      const before = td ? getComputedStyle(td).borderWidth : null
      // 触发 hover
      const box = td.getBoundingClientRect()
      // 已在表格内（点击过），hover 一下单元格
      // 直接读取 hover 相关 computed 变化困难，改为检查是否有 hover 规则
      const hasHoverRules = (() => {
        let found = false
        for (const sheet of document.styleSheets) {
          try {
            for (const rule of sheet.cssRules) {
              const sel = rule.selectorText || ''
              if (sel.includes('ne-table') && sel.includes(':hover')) { found = true; break }
            }
          } catch (e) { /* noop */ }
        }
        return found
      })()

      return {
        wrapOverflowX: getComputedStyle(wrap).overflowX,
        rowCtrlX: Math.round(rcLeft), wrapX: Math.round(wrapLeft),
        rowCtrlOutsideLeft: Math.round(wrapLeft - rcLeft),
        overflowChain,
        visuallyClipped,
        hasNativeHoverRules: hasHoverRules,
      }
    })
    console.log(`\n===== ${exp.name} =====`)
    console.log(JSON.stringify(result, null, 2))
    await page.screenshot({ path: `D:/Code/MyTest/GoDemo/frontend/probe-${exp.name}.png` })
    await page.close()
  }
  await browser.close()
}

main().catch((e) => {
  console.error('脚本异常:', e)
  process.exit(1)
})
