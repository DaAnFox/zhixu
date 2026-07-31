/**
 * 边界回归：多列表格 / 超宽单元格（滚动兜底）/ 代码块不受影响
 */
import { chromium } from 'playwright'

const VIEWPORT = { width: 1440, height: 900 }

async function setup(page) {
  await page.goto('http://localhost:5199/#/knowledge', { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForTimeout(5000)
  const docItem = page.locator('.doc-item').first()
  if (await docItem.count() > 0) await docItem.click()
  await page.waitForTimeout(4000)
  return page.evaluate((html) => {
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
    if (!inst || !inst.exposed || typeof inst.exposed.appendContent !== 'function') return false
    inst.exposed.appendContent(html, true)
    return true
  }, arguments[1])
}

async function measure(page) {
  return page.evaluate(() => {
    const engine = document.querySelector('.ne-engine')
    const wrap = document.querySelector('.editor-scroll-wrap')
    const table = document.querySelector('.ne-engine table.ne-table')
    if (!table) return null
    const tr = table.getBoundingClientRect()
    const wr = wrap.getBoundingClientRect()
    const er = engine.getBoundingClientRect()
    const wrapEl = table.closest('ne-table-wrap')
    const wrapRect = wrapEl ? wrapEl.getBoundingClientRect() : null
    return {
      tableW: Math.round(tr.width),
      tableRight: Math.round(tr.right),
      wrapRight: Math.round(wr.right),
      contentWidth: Math.round(er.width - 60),
      tableWrapScrollW: wrapRect ? wrapRect.width : null,
      tableWrapScrollable: wrapRect ? Math.round(wrapRect.width) < Math.round(tr.width) : null,
      cols: table.querySelectorAll('colgroup col').length,
    }
  })
}

async function main() {
  const browser = await chromium.launch({ headless: true })
  const page = await browser.newPage({ viewport: VIEWPORT })

  // 场景1: 多列表格（6列）
  const cols6 = Array.from({ length: 6 }, (_, i) => `<td>列${i + 1}</td>`).join('')
  await setup(page, `<table><tbody><tr>${cols6}</tr><tr>${cols6}</tr></tbody></table>`)
  await page.waitForTimeout(2500)
  const m1 = await measure(page)
  console.log(`场景1 6列表格: cols=${m1.cols} tableW=${m1.tableW} 内容区=${m1.contentWidth} 溢出=${m1.tableRight - m1.wrapRight > 0 ? '+' + (m1.tableRight - m1.wrapRight) : 0}`)
  console.log(m1.tableW <= m1.contentWidth ? '  ✅ 未溢出' : '  ❌ 溢出!')

  // 场景2: 超宽单元格内容（长字符串 → wrap 滚动兜底）
  const longText = '这是一个超长的单元格内容'.repeat(15)
  await setup(page, `<table><tbody><tr><td>${longText}</td><td>b</td></tr></tbody></table>`)
  await page.waitForTimeout(2500)
  const m2 = await measure(page)
  console.log(`场景2 超宽内容: tableW=${m2.tableW} 内容区=${m2.contentWidth} wrap可滚=${m2.tableWrapScrollable} 表格右缘=${m2.tableRight} wrap右缘=${m2.wrapRight}`)
  console.log(m2.tableRight <= m2.wrapRight ? '  ✅ 未溢出编辑区（wrap 内滚动兜底）' : '  ❌ 溢出编辑区!')

  // 场景3: 窄表格（用户拖窄后 width:auto 不应撑满）
  await setup(page, `<table style="width:300px"><tbody><tr><td>窄</td><td>表格</td></tr></tbody></table>`)
  await page.waitForTimeout(2500)
  const m3 = await measure(page)
  console.log(`场景3 窄表格: tableW=${m3.tableW} 内容区=${m3.contentWidth}`)
  console.log(m3.tableW <= 400 ? `  ✅ 保持窄宽度（未强制撑满）` : `  ⚠️ 宽度 ${m3.tableW}（检查是否被撑满）`)

  await browser.close()
}

main().catch((e) => {
  console.error('脚本异常:', e)
  process.exit(1)
})
