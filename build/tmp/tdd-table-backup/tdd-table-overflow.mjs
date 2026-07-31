/**
 * TDD RED: 表格溢出断言脚本
 *
 * 预期失败（当前代码状态）：
 *   1. table.ne-table 渲染宽度 750px > 内容区宽度（engine 750 - padding 80 = 670px）
 *   2. 表格右边缘 1271 > 编辑区可视右边缘（wrap right = 1440 但大纲面板 left=1220，表格与大纲面板重叠）
 *   3. ne-engine 左右 padding 为 40px（要求 30px）
 *
 * 期望（修复后）：
 *   1. table 渲染宽度 <= 内容区宽度（表格自适应）
 *   2. 表格右边缘 <= wrap 可视右边缘（不溢出编辑区）
 *   3. ne-engine 左右 padding === 30px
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

async function injectTable(page) {
  const result = await page.evaluate((html) => {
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
    if (!inst || !inst.exposed || typeof inst.exposed.appendContent !== 'function') {
      return { ok: false }
    }
    inst.exposed.appendContent(html, true)
    return { ok: true }
  }, TABLE_HTML)
  return result.ok
}

async function main() {
  const browser = await chromium.launch({ headless: true })
  const page = await browser.newPage({ viewport: VIEWPORT })
  const errors = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })

  await page.goto('http://localhost:5199/#/knowledge', { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForTimeout(5000)

  const docItem = page.locator('.doc-item').first()
  if (await docItem.count() > 0) await docItem.click()
  await page.waitForTimeout(4000)

  const injected = await injectTable(page)
  if (!injected) {
    console.log('FAIL: 无法注入表格到编辑器')
    process.exit(1)
  }
  await page.waitForTimeout(2500)

  const m = await page.evaluate(() => {
    const engine = document.querySelector('.ne-engine')
    const wrap = document.querySelector('.editor-scroll-wrap')
    const table = document.querySelector('.ne-engine table.ne-table')
    const outline = document.querySelector('.outline-panel')
    const rect = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { w: Math.round(r.width), x: Math.round(r.left), right: Math.round(r.right) }
    }
    const cs = table ? getComputedStyle(table) : null
    const engineCs = engine ? getComputedStyle(engine) : null
    const contentWidth = engine ? Math.round(engine.clientWidth - parseFloat(engineCs.paddingLeft) - parseFloat(engineCs.paddingRight)) : 0
    return {
      table: rect(table),
      tableMaxWidth: cs ? cs.maxWidth : null,
      tableWidthStyle: cs ? cs.width : null,
      tableInlineWidth: table ? table.getAttribute('style') : null,
      engine: rect(engine),
      wrap: rect(wrap),
      outline: rect(outline),
      enginePaddingLeft: engineCs ? parseFloat(engineCs.paddingLeft) : null,
      enginePaddingRight: engineCs ? parseFloat(engineCs.paddingRight) : null,
      contentWidth,
      bodyScrollW: document.body.scrollWidth,
      bodyClientW: document.body.clientWidth,
    }
  })

  console.log('=== 实测数据 ===')
  console.log(JSON.stringify(m, null, 2))

  const failures = []

  // 断言 1: 表格宽度 <= 内容区宽度（自适应）
  if (!m.table) {
    failures.push('表格未渲染')
  } else if (m.table.w > m.contentWidth) {
    failures.push(`断言1失败: 表格宽 ${m.table.w}px > 内容区宽 ${m.contentWidth}px`)
  } else {
    console.log(`✅ 断言1: 表格 ${m.table.w}px <= 内容区 ${m.contentWidth}px`)
  }

  // 断言 2: 表格右边缘不超出编辑区（不压大纲面板）
  if (m.table && m.wrap) {
    if (m.table.right > m.wrap.right) {
      failures.push(`断言2失败: 表格右边缘 ${m.table.right} > 编辑区右边缘 ${m.wrap.right}`)
    } else {
      console.log(`✅ 断言2: 表格右边缘 ${m.table.right} <= 编辑区右边缘 ${m.wrap.right}`)
    }
    if (m.outline && m.table.right > m.outline.x) {
      failures.push(`断言2b失败: 表格右边缘 ${m.table.right} 越过大纲面板左边缘 ${m.outline.x}`)
    } else if (m.outline) {
      console.log(`✅ 断言2b: 表格右边缘 ${m.table.right} 不越过大纲面板左边缘 ${m.outline.x}`)
    }
  }

  // 断言 3: ne-engine 左右 padding === 30px
  if (m.enginePaddingLeft !== 30 || m.enginePaddingRight !== 30) {
    failures.push(`断言3失败: engine padding 左=${m.enginePaddingLeft} 右=${m.enginePaddingRight}（期望 30/30）`)
  } else {
    console.log(`✅ 断言3: engine padding 左=右=30px`)
  }

  // 断言 4: 页面无水平溢出
  if (m.bodyScrollW > m.bodyClientW) {
    failures.push(`断言4失败: body 水平溢出 ${m.bodyScrollW} > ${m.bodyClientW}`)
  } else {
    console.log(`✅ 断言4: body 无水平溢出`)
  }

  console.log('')
  if (failures.length > 0) {
    console.log('❌ RED 失败断言:')
    failures.forEach(f => console.log('   -', f))
    process.exit(1)
  }
  console.log('🎉 GREEN 全部断言通过')
  await browser.close()
}

main().catch((e) => {
  console.error('脚本异常:', e)
  process.exit(1)
})
