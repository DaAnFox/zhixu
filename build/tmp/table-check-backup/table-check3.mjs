/**
 * 模拟用户拖宽列（改 col width），验证滚动条是否触发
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

  // 注入普通表格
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
      inst.exposed.appendContent('<table><tbody><tr><td>a</td><td>b</td><td>c</td></tr><tr><td>1</td><td>2</td><td>3</td></tr></tbody></table>', true)
      return true
    }
    return false
  })
  await page.waitForTimeout(2500)

  const measure = () => page.evaluate(() => {
    const wrap = document.querySelector('.ne-engine ne-table-wrap')
    const table = document.querySelector('.ne-engine table.ne-table')
    const cols = Array.from(table.querySelectorAll('colgroup col'))
    return {
      colWidths: cols.map(c => c.getAttribute('width')),
      tableW: Math.round(table.getBoundingClientRect().width),
      wrapScrollW: wrap.scrollWidth, wrapClientW: wrap.clientWidth,
      hasHScrollbar: wrap.scrollWidth > wrap.clientWidth,
    }
  })

  console.log('初始:', JSON.stringify(await measure()))

  // 模拟用户拖宽：把 col width 改为 300/300/300 = 900 > 688
  await page.evaluate(() => {
    const table = document.querySelector('.ne-engine table.ne-table')
    const cols = Array.from(table.querySelectorAll('colgroup col'))
    cols.forEach((c, i) => c.setAttribute('width', '300'))
  })
  await page.waitForTimeout(600)
  console.log('拖宽到900后:', JSON.stringify(await measure()))

  // 再拖到 500/500/500 = 1500
  await page.evaluate(() => {
    const table = document.querySelector('.ne-engine table.ne-table')
    const cols = Array.from(table.querySelectorAll('colgroup col'))
    cols.forEach((c, i) => c.setAttribute('width', '500'))
  })
  await page.waitForTimeout(600)
  console.log('拖宽到1500后:', JSON.stringify(await measure()))

  // 检查滚动条出现时 wrap 的实际状态
  const s = await page.evaluate(() => {
    const wrap = document.querySelector('.ne-engine ne-table-wrap')
    const inner = document.querySelector('.ne-engine ne-table-inner-wrap')
    return {
      wrapOverflowX: getComputedStyle(wrap).overflowX,
      innerOverflowX: getComputedStyle(inner).overflowX,
      // wrap 上是否有 webkit scrollbar 定制
      wrapHasScrollbarStyle: (() => {
        for (const sheet of document.styleSheets) {
          try {
            for (const rule of sheet.cssRules) {
              if ((rule.selectorText || '').includes('ne-table-wrap::-webkit-scrollbar')) return rule.cssText.slice(0, 150)
            }
          } catch (e) { /* noop */ }
        }
        return null
      })(),
    }
  })
  console.log('滚动条样式状态:', JSON.stringify(s, null, 2))
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/table-check-5-widetable.png' })

  await browser.close()
}

main().catch((e) => {
  console.error('脚本异常:', e)
  process.exit(1)
})
