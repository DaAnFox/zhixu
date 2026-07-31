/**
 * 探查：为什么 inline width 900 渲染仍 688（引擎隐藏约束？）
 */
import { chromium } from 'playwright'

const VIEWPORT = { width: 1440, height: 900 }

async function main() {
  const browser = await chromium.launch({ headless: true })
  const page = await browser.newPage({ viewport: VIEWPORT })

  await page.goto('http://localhost:5199/#/knowledge', { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForTimeout(5000)
  const docItem = page.locator('.doc-item').first()
  if (await docItem.count() > 0) await docItem.click()
  await page.waitForTimeout(4000)

  // 注入表格
  await page.evaluate(() => {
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
      inst.exposed.appendContent('<table style="width:690px"><colgroup><col width="230"><col width="230"><col width="230"></colgroup><tbody><tr><td>a</td><td>b</td><td>c</td></tr><tr><td>1</td><td>2</td><td>3</td></tr></tbody></table>', true)
      return true
    }
    return false
  })
  await page.waitForTimeout(2500)

  const probe = await page.evaluate(() => {
    const table = document.querySelector('.ne-engine table.ne-table')
    const box = table.closest('ne-table-box')
    const inner = table.closest('ne-table-inner-wrap')
    const wrap = table.closest('ne-table-wrap')
    const cs = getComputedStyle(table)
    const boxCs = getComputedStyle(box)
    const innerCs = getComputedStyle(inner)
    return {
      tableInline: table.getAttribute('style'),
      tableCS: { width: cs.width, maxWidth: cs.maxWidth, minWidth: cs.minWidth, tableLayout: cs.tableLayout, display: cs.display },
      boxInline: box.getAttribute('style'),
      boxCS: { width: boxCs.width, maxWidth: boxCs.maxWidth, display: boxCs.display },
      innerCS: { width: innerCs.width, overflowX: innerCs.overflowX, maxWidth: innerCs.maxWidth, display: innerCs.display },
      wrapCS: { width: getComputedStyle(wrap).width, overflowX: getComputedStyle(wrap).overflowX },
      rects: {
        table: Math.round(table.getBoundingClientRect().width),
        box: Math.round(box.getBoundingClientRect().width),
        inner: Math.round(inner.getBoundingClientRect().width),
        wrap: Math.round(wrap.getBoundingClientRect().width),
      },
      // 是否有其他元素给 table 施加约束（查所有匹配 table 的规则）
      tableRules: (() => {
        const rules = []
        for (const sheet of document.styleSheets) {
          try {
            for (const rule of sheet.cssRules) {
              const sel = rule.selectorText || ''
              if ((sel.includes('ne-table') || sel.includes('.ne-table')) && /width|max-width|min-width/.test(rule.style?.cssText || '')) {
                rules.push({ sel: sel.slice(0, 80), css: rule.style.cssText.slice(0, 120) })
              }
            }
          } catch (e) { /* noop */ }
        }
        return rules.slice(0, 20)
      })(),
    }
  })
  console.log('探查结果:', JSON.stringify(probe, null, 2))

  // 然后强制改 width 900，再测
  await page.evaluate(() => {
    const table = document.querySelector('.ne-engine table.ne-table')
    table.style.width = '900px'
  })
  await page.waitForTimeout(800)
  const after = await page.evaluate(() => {
    const table = document.querySelector('.ne-engine table.ne-table')
    const cs = getComputedStyle(table)
    return {
      tableInline: table.getAttribute('style'),
      csWidth: cs.width,
      csMaxWidth: cs.maxWidth,
      rectW: Math.round(table.getBoundingClientRect().width),
      innerScrollW: table.closest('ne-table-inner-wrap').scrollWidth,
      innerClientW: table.closest('ne-table-inner-wrap').clientWidth,
    }
  })
  console.log('改900后:', JSON.stringify(after, null, 2))

  await browser.close()
}

main().catch((e) => {
  console.error('脚本异常:', e)
  process.exit(1)
})
