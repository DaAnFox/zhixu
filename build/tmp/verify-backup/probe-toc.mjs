/**
 * toc DOM 结构探查：pin 按钮、挂载位置、类切换机制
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

  const info = await page.evaluate(() => {
    const toc = document.querySelector('.ne-toc-view')
    if (!toc) return { found: false }
    // 完整 DOM 树（3 层深）
    const dumpTree = (el, depth) => {
      if (depth > 4) return
      const children = Array.from(el.children)
      console.log('  '.repeat(depth) + `<${el.tagName.toLowerCase()} class="${(el.className || '').toString().slice(0, 60)}" style="${(el.getAttribute('style') || '').slice(0, 60)}">`)
      children.forEach(c => dumpTree(c, depth + 1))
    }
    // 用返回值替代 console
    const tree = []
    const walk = (el, depth) => {
      if (depth > 4) return
      tree.push({
        depth,
        tag: el.tagName.toLowerCase(),
        cls: (el.className || '').toString().slice(0, 70),
        style: (el.getAttribute('style') || '').slice(0, 60),
        text: (el.textContent || '').trim().slice(0, 20),
        rect: (() => { const r = el.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) } })(),
      })
      Array.from(el.children).forEach(c => walk(c, depth + 1))
    }
    walk(toc, 0)
    // toc 挂载位置：祖先链
    const ancestors = []
    let p = toc.parentElement
    let d = 0
    while (p && d < 6) {
      ancestors.push({ tag: p.tagName.toLowerCase(), cls: (p.className || '').toString().slice(0, 50) })
      p = p.parentElement
      d++
    }
    return { found: true, tree, ancestors }
  })
  console.log('toc 结构:', JSON.stringify(info, null, 2))

  // 测试 hover 在 toc 上是否有类变化
  const tocBox = await page.locator('.ne-toc-view').boundingBox()
  if (tocBox) {
    await page.mouse.move(tocBox.x + 150, tocBox.y + tocBox.height / 2)
    await page.waitForTimeout(800)
    const afterHover = await page.evaluate(() => {
      const toc = document.querySelector('.ne-toc-view')
      return { cls: toc ? toc.className : null }
    })
    console.log('hover 后 toc 类:', afterHover.cls)
  }

  await browser.close()
}

main().catch((e) => {
  console.error('脚本异常:', e)
  process.exit(1)
})
