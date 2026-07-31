/**
 * 列宽比例回归：显式 colgroup 宽度（100/650）注入后，渲染宽度是否按比例保留
 * 若列按比例缩放 → 用户拖拽列宽功能不受影响（表格自适应内容区宽度）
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

  // 注入带 colgroup 的表格：col1=100, col2=650
  const TABLE = `
<table>
  <colgroup>
    <col width="100">
    <col width="650">
  </colgroup>
  <tbody>
    <tr><td>窄列</td><td>宽列</td></tr>
    <tr><td>A</td><td>B</td></tr>
  </tbody>
</table>
`
  await page.evaluate((html) => {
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
      inst.exposed.appendContent(html, true)
      return true
    }
    return false
  }, TABLE)
  await page.waitForTimeout(2500)

  const m = await page.evaluate(() => {
    const table = document.querySelector('.ne-engine table.ne-table')
    if (!table) return null
    const engine = document.querySelector('.ne-engine')
    const tr = table.getBoundingClientRect()
    const er = engine.getBoundingClientRect()
    const colWidths = Array.from(table.querySelectorAll('colgroup col')).map(c => c.getAttribute('width') || c.style.width || '')
    // 实测每列渲染宽度
    const row = table.querySelector('tbody tr')
    const cellWidths = row ? Array.from(row.children).map(c => Math.round(c.getBoundingClientRect().width)) : []
    return {
      tableW: Math.round(tr.width),
      contentWidth: Math.round(er.width - 60),
      colWidths,
      cellWidths,
      ratio: cellWidths.length === 2 ? Math.round(cellWidths[0] / cellWidths[1] * 100) / 100 : null,
    }
  })
  console.log('列宽比例实测:', JSON.stringify(m, null, 2))
  // 期望：100:650 ≈ 0.154
  const ok = m.ratio !== null && m.ratio > 0.1 && m.ratio < 0.25
  console.log(ok ? '✅ 列宽比例保留（用户拖拽列宽不受影响）' : '⚠️ 列宽比例异常')

  await browser.close()
}

main().catch((e) => {
  console.error('脚本异常:', e)
  process.exit(1)
})
