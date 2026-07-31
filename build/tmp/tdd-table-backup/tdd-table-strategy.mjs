/**
 * GREEN 技术准备：测试不同 CSS 策略对表格渲染宽度的约束效果
 */
import { chromium } from 'playwright'

const VIEWPORT = { width: 1440, height: 900 }

const TABLE_HTML = `
<table>
  <tbody>
    <tr><td>单元格1</td><td>单元格2</td><td>单元格3</td></tr>
    <tr><td>数据A</td><td>数据B</td><td>数据C</td></tr>
  </tbody>
</table>
`

async function main() {
  const browser = await chromium.launch({ headless: true })
  const page = await browser.newPage({ viewport: VIEWPORT })

  await page.goto('http://localhost:5199/#/knowledge', { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForTimeout(5000)
  const docItem = page.locator('.doc-item').first()
  if (await docItem.count() > 0) await docItem.click()
  await page.waitForTimeout(4000)

  // 注入表格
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
  }, TABLE_HTML)
  await page.waitForTimeout(2500)

  // 依次测试策略
  const strategies = [
    { name: '0-baseline', css: '' },
    { name: '1-maxWidth-fixed', css: 'table.ne-table { max-width: 668px !important; }' },
    { name: '2-width-100pct', css: 'table.ne-table { width: 100% !important; }' },
    { name: '3-width-fixed', css: 'table.ne-table { width: 668px !important; }' },
    { name: '4-col-auto', css: 'table.ne-table { width: 100% !important; } table.ne-table colgroup col { width: auto !important; }' },
    { name: '5-maxWidth-important', css: 'table.ne-table { max-width: 100% !important; width: auto !important; }' },
    { name: '6-wrap-fix', css: 'table.ne-table { max-width: 100% !important; } table.ne-table colgroup col { max-width: 100% !important; }' },
  ]

  for (const s of strategies) {
    // 移除之前的 style 标签，注入当前策略
    await page.evaluate((css) => {
      const old = document.getElementById('test-strategy')
      if (old) old.remove()
      if (!css) return
      const style = document.createElement('style')
      style.id = 'test-strategy'
      style.textContent = css
      document.head.appendChild(style)
    }, s.css)
    await page.waitForTimeout(300)

    const m = await page.evaluate(() => {
      const table = document.querySelector('.ne-engine table.ne-table')
      const engine = document.querySelector('.ne-engine')
      const box = table ? table.closest('ne-table-box') || table.closest('.ne-table-box') : null
      if (!table || !engine) return null
      const tr = table.getBoundingClientRect()
      const er = engine.getBoundingClientRect()
      const br = box ? box.getBoundingClientRect() : null
      const cs = getComputedStyle(table)
      return {
        tableW: Math.round(tr.width),
        tableX: Math.round(tr.left),
        tableRight: Math.round(tr.right),
        engineLeft: Math.round(er.left),
        engineRight: Math.round(er.right),
        contentLeft: Math.round(er.left + parseFloat(getComputedStyle(engine).paddingLeft)),
        contentRight: Math.round(er.right - parseFloat(getComputedStyle(engine).paddingRight)),
        boxW: br ? Math.round(br.width) : null,
        csWidth: cs.width,
        csMaxWidth: cs.maxWidth,
      }
    })
    console.log(`[${s.name}] tableW=${m.tableW} 内容区=${m.contentRight - m.contentLeft} 溢出=${m.tableRight - m.contentRight > 0 ? '+' + (m.tableRight - m.contentRight) : 0} csWidth=${m.csWidth} csMaxWidth=${m.csMaxWidth}`)
  }

  await browser.close()
}

main().catch((e) => {
  console.error('脚本异常:', e)
  process.exit(1)
})
