/**
 * toc 重叠细节探查：toc 背景、z-index、内容与 toc 的几何关系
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
    const engine = document.querySelector('.ne-engine')
    const toc = document.querySelector('.ne-toc-view')
    const getRect = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) }
    }
    const tocCs = toc ? getComputedStyle(toc) : null
    // 内容层：engine 内所有 hole/段落元素中最大的
    const contentEls = engine ? Array.from(engine.children).map(el => ({ tag: el.tagName, cls: (el.className || '').toString().slice(0, 40), rect: getRect(el) })) : []
    return {
      engine: getRect(engine),
      toc: getRect(toc),
      tocBg: tocCs ? tocCs.backgroundColor : null,
      tocPosition: tocCs ? tocCs.position : null,
      tocZIndex: tocCs ? tocCs.zIndex : null,
      tocBoxShadow: tocCs ? tocCs.boxShadow : null,
      tocBorder: tocCs ? tocCs.borderLeft + ' / ' + tocCs.borderRight : null,
      contentEls,
      // toc 是否覆盖内容
      tocOverlapsContent: toc && contentEls.some(el => el.rect && el.rect.right > toc.getBoundingClientRect().left),
    }
  })
  console.log('toc 探查:', JSON.stringify(info, null, 2))
  await browser.close()
}

main().catch((e) => {
  console.error('脚本异常:', e)
  process.exit(1)
})
