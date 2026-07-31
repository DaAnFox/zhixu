/**
 * 方向1 + toc 固定展开 验证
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
  await page.waitForTimeout(5000)

  const m = await page.evaluate(() => {
    const engine = document.querySelector('.ne-engine')
    const toc = document.querySelector('.ne-toc-view')
    const pinWrap = document.querySelector('.ne-toc-pin .ne-toc-pin-wrap')
    const getRect = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { w: Math.round(r.width), x: Math.round(r.left), right: Math.round(r.right) }
    }
    // 内容层 = engine 直接子元素（段落/标题）
    const contentEls = engine ? Array.from(engine.children).map(el => ({ tag: el.tagName, cls: (el.className || '').toString().slice(0, 30), rect: getRect(el) })) : []
    return {
      toc: getRect(toc),
      tocClasses: toc ? toc.className : null,
      pinWrapDisplay: pinWrap ? getComputedStyle(pinWrap).display : null,
      contentEls,
      tocOverlapsContent: toc && contentEls.some(el => el.rect && el.rect.right > toc.getBoundingClientRect().left),
      bodyScrollW: document.body.scrollWidth,
      bodyClientW: document.body.clientWidth,
    }
  })
  console.log('验证结果:', JSON.stringify(m, null, 2))
  console.log(`\ntoc 宽: ${m.toc?.w}px | 收起按钮隐藏: ${m.pinWrapDisplay === 'none' ? '✅' : '❌'} | 内容与toc重叠: ${m.tocOverlapsContent ? '❌' : '✅ 无重叠'}`)
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/verify-5-toc-fixed.png' })

  // 注入表格验证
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
      inst.exposed.appendContent('<table><tbody><tr><td>单元格1</td><td>单元格2</td><td>单元格3</td></tr><tr><td>数据A</td><td>数据B</td><td>数据C</td></tr></tbody></table>', true)
    }
  })
  await page.waitForTimeout(2500)
  const tableM = await page.evaluate(() => {
    const table = document.querySelector('.ne-engine table.ne-table')
    const toc = document.querySelector('.ne-toc-view')
    if (!table) return null
    const tr = table.getBoundingClientRect()
    const tocRect = toc ? toc.getBoundingClientRect() : null
    return {
      tableW: Math.round(tr.width),
      tableRight: Math.round(tr.right),
      tocLeft: tocRect ? Math.round(tocRect.left) : null,
      tableOverToc: tocRect ? Math.round(tr.right - tocRect.left) : null,
    }
  })
  console.log('\n表格:', JSON.stringify(tableM, null, 2))
  console.log(`表格 ${tableM?.tableW}px 右缘 ${tableM?.tableRight} vs toc 左缘 ${tableM?.tocLeft} → ${tableM?.tableOverToc > 0 ? '❌ 压 toc' : '✅ 不压 toc'}`)
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/verify-6-table-toc.png' })

  await browser.close()
}

main().catch((e) => {
  console.error('脚本异常:', e)
  process.exit(1)
})
