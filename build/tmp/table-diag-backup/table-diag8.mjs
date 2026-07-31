/**
 * 表格插入实测 v8：注入表格 HTML，测量渲染宽度/溢出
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
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log(`[page.error] ${msg.text()}`)
  })

  await page.goto('http://localhost:5199/#/knowledge', { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForTimeout(5000)

  const docItem = page.locator('.doc-item').first()
  if (await docItem.count() > 0) await docItem.click()
  await page.waitForTimeout(4000)

  // 注入表格
  const inject = await page.evaluate((html) => {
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
    if (!inst) return { ok: false }
    const exposed = inst.exposed
    if (exposed && typeof exposed.appendContent === 'function') {
      exposed.appendContent(html, true)
      return { ok: true, method: 'appendContent' }
    }
    return { ok: false, reason: 'no appendContent' }
  }, TABLE_HTML)
  console.log('注入结果:', JSON.stringify(inject))

  await page.waitForTimeout(2500)
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/table-diag-14-injected.png' })

  // 测量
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
        const innerEl = t.closest('ne-table-inner-wrap') || t.closest('.ne-table-inner-wrap')
        const holeEl = t.closest('ne-table-hole') || t.closest('.ne-table-hole')
        return {
          i, tag: t.tagName.toLowerCase(),
          cls: t.className.toString().slice(0, 50),
          w: Math.round(r.width), x: Math.round(r.left), right: Math.round(r.right),
          wrapRect: getRect(wrapEl), boxRect: getRect(boxEl), innerRect: getRect(innerEl), holeRect: getRect(holeEl),
          inlineWidth: t.getAttribute('width'), styleWidth: t.style.width,
          colWidths: Array.from(t.querySelectorAll('colgroup col')).map(c => c.getAttribute('width') || c.style.width || ''),
          computedTableLayout: getComputedStyle(t).tableLayout,
          computedWidth: getComputedStyle(t).width,
        }
      })
    const overflow = {
      editorBodyScrollW: document.querySelector('.ne-editor-body')?.scrollWidth,
      editorBodyClientW: document.querySelector('.ne-editor-body')?.clientWidth,
      wrapScrollW: wrap?.scrollWidth,
      wrapClientW: wrap?.clientWidth,
      engineScrollW: engine?.scrollWidth,
      engineClientW: engine?.clientWidth,
      bodyScrollW: document.body.scrollWidth,
      bodyClientW: document.body.clientWidth,
    }
    return { engine: getRect(engine), wrap: getRect(wrap), viewportW: window.innerWidth, tables, overflow, outlinePanel: getRect(document.querySelector('.outline-panel')) }
  })
  console.log('表格实测:', JSON.stringify(measure, null, 2))

  await browser.close()
}

main().catch((e) => {
  console.error('脚本失败:', e)
  process.exit(1)
})
