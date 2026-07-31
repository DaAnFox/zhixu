/**
 * 表格插入实测 v7：通过 Vue 组件实例注入表格 HTML
 */
import { chromium } from 'playwright'

const VIEWPORT = { width: 1440, height: 900 }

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

  // 探测 Vue 组件实例链，找到 YuqueRichText 实例
  const probe = await page.evaluate(() => {
    const wrap = document.querySelector('.editor-scroll-wrap')
    if (!wrap) return { error: 'no wrap' }
    // 找 YuqueRichText 渲染的容器（ref=container 的 div）
    const containers = []
    let el = wrap
    // 向上找 __vueParentComponent
    const chain = []
    let cur = wrap
    while (cur && chain.length < 12) {
      const key = Object.keys(cur).find(k => k.startsWith('__vue'))
      if (key) chain.push({ key, parent: !!cur[key] })
      cur = cur.parentElement
    }
    // 从 wrap 往下找
    const vc = wrap.__vueParentComponent
    const names = []
    let inst = vc
    let depth = 0
    while (inst && depth < 10) {
      const type = inst.type || {}
      const name = type.name || type.__name || (typeof type === 'object' && type.name) || (type.setup && 'setup-comp') || '?'
      names.push(name)
      inst = inst.parent
      depth++
    }
    return { chain, componentChain: names }
  })
  console.log('组件链探测:', JSON.stringify(probe, null, 2))

  // 尝试通过组件链找到 YuqueRichText 并调用 appendContent
  const inject = await page.evaluate(() => {
    const findYuque = () => {
      // 遍历所有元素的 __vueParentComponent 链
      const visited = new Set()
      const queue = [document.querySelector('.editor-scroll-wrap')]
      while (queue.length) {
        const el = queue.shift()
        if (!el || visited.has(el)) continue
        visited.add(el)
        let inst = el.__vueParentComponent || (el.__vue_app__ && null)
        // 向上遍历
        let guard = 0
        while (inst && guard < 30) {
          const type = inst.type || {}
          const name = type.name || type.__name || ''
          if (name === 'YuqueRichText') {
            return { found: true, inst, name }
          }
          inst = inst.parent
          guard++
        }
        for (const child of el.children || []) queue.push(child)
      }
      return { found: false }
    }
    const r = findYuque()
    if (!r.found) return { ok: false, reason: 'not found' }
    // 访问 exposed 方法
    const exposed = r.inst.exposed
    const keys = exposed ? Object.keys(exposed) : []
    return { ok: true, keys }
  })
  console.log('注入探测:', JSON.stringify(inject, null, 2))

  await browser.close()
}

main().catch((e) => {
  console.error('脚本失败:', e)
  process.exit(1)
})
