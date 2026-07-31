/**
 * 方案C 疑问验证 v2：专注列宽超宽滚动条触发 + 表格后段落位置
 */
import { chromium } from 'playwright'

const VIEWPORT = { width: 1440, height: 900 }

const PLAN_C = `
html body .editor-layout .ne-engine ne-table-wrap { overflow-x: visible !important; }
html body .editor-layout .ne-engine ne-table-inner-wrap { overflow-x: scroll !important; width: auto !important; max-width: none !important; }
html body .editor-layout .ne-engine ne-table-box { display: block !important; width: 100% !important; overflow: hidden !important; }
html body .editor-layout .ne-engine table.ne-table { width: auto !important; max-width: 100% !important; }
`

async function openEditor(page) {
  await page.goto('http://localhost:5199/#/knowledge', { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForTimeout(5000)
  const docItem = page.locator('.doc-item').first()
  if (await docItem.count() > 0) await docItem.click()
  await page.waitForTimeout(4000)
}

async function injectContent(page, html) {
  return page.evaluate((h) => {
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
      inst.exposed.appendContent(h, true)
      return true
    }
    return false
  }, html)
}

async function applyProbe(page, css) {
  await page.evaluate((css) => {
    const old = document.getElementById('probe-restore')
    if (old) old.remove()
    const style = document.createElement('style')
    style.id = 'probe-restore'
    style.textContent = css
    document.head.appendChild(style)
  }, css)
  await page.waitForTimeout(400)
}

async function measure(page) {
  return page.evaluate(() => {
    const table = document.querySelector('.ne-engine table.ne-table')
    const hole = table ? table.closest('ne-table-hole') : null
    const inner = table ? table.closest('ne-table-inner-wrap') : null
    const getRect = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), bottom: Math.round(r.bottom) }
    }
    // 表格后的段落：hole 之后的兄弟元素里第一个段落
    let nextEl = hole ? hole.nextElementSibling : null
    // 找到带文字内容的块级元素
    let nextBlock = null
    while (nextEl && nextEl.children.length === 0) nextEl = nextEl.nextElementSibling
    if (nextEl && nextEl.children.length > 0) nextBlock = nextEl
    return {
      table: getRect(table),
      hole: getRect(hole),
      inner: getRect(inner),
      innerHScroll: inner ? inner.scrollWidth > inner.clientWidth : null,
      innerScrollW: inner ? inner.scrollWidth : null,
      innerClientW: inner ? inner.clientWidth : null,
      innerHeight: inner ? Math.round(inner.getBoundingClientRect().height) : null,
      tableHeight: table ? Math.round(table.getBoundingClientRect().height) : null,
      nextBlockTag: nextBlock ? nextBlock.tagName : null,
      nextBlock: getRect(nextBlock),
      nextBlockTopDelta: table && nextBlock ? Math.round(nextBlock.getBoundingClientRect().top - table.getBoundingClientRect().bottom) : null,
      holeMarginBottom: hole ? getComputedStyle(hole).marginBottom : null,
    }
  })
}

async function main() {
  const browser = await chromium.launch({ headless: true })
  const page = await browser.newPage({ viewport: VIEWPORT })
  await openEditor(page)
  await applyProbe(page, PLAN_C)
  // 注入: 表格 + 明确的后续段落
  await injectContent(page, `<table><tbody><tr><td>单元格1</td><td>单元格2</td><td>单元格3</td></tr><tr><td>数据A</td><td>数据B</td><td>数据C</td></tr></tbody></table><p>这是表格后专属段落XXX</p>`)
  await page.waitForTimeout(2500)

  console.log('=== 初始（列宽均分 688/3）===')
  console.log(JSON.stringify(await measure(page), null, 2))

  // 找表格后段落（内容包含 XXX）
  const paraInfo = await page.evaluate(() => {
    const paras = Array.from(document.querySelectorAll('.ne-engine p, .ne-engine ne-p'))
      .filter(p => (p.textContent || '').includes('表格后专属段落'))
    if (paras.length === 0) return { found: false }
    const p = paras[0]
    const r = p.getBoundingClientRect()
    return { found: true, top: Math.round(r.top), bottom: Math.round(r.bottom), tag: p.tagName }
  })
  console.log('表格后段落:', JSON.stringify(paraInfo, null, 2))

  // 状态: 列宽 900
  await page.evaluate(() => {
    const table = document.querySelector('.ne-engine table.ne-table')
    const cols = table.querySelectorAll('colgroup col')
    cols.forEach(c => c.setAttribute('width', '300'))
  })
  await page.waitForTimeout(800)
  console.log('=== 列宽900 ===')
  const m900 = await measure(page)
  console.log(JSON.stringify(m900, null, 2))

  // 状态: 列宽 1200
  await page.evaluate(() => {
    const table = document.querySelector('.ne-engine table.ne-table')
    const cols = table.querySelectorAll('colgroup col')
    cols.forEach(c => c.setAttribute('width', '400'))
  })
  await page.waitForTimeout(800)
  console.log('=== 列宽1200 ===')
  console.log(JSON.stringify(await measure(page), null, 2))

  // 状态: 列宽 200（缩窄）
  await page.evaluate(() => {
    const table = document.querySelector('.ne-engine table.ne-table')
    const cols = table.querySelectorAll('colgroup col')
    cols.forEach(c => c.setAttribute('width', '120'))
  })
  await page.waitForTimeout(800)
  console.log('=== 列宽360（缩窄）===')
  console.log(JSON.stringify(await measure(page), null, 2))

  await browser.close()
}

main().catch((e) => {
  console.error('脚本异常:', e)
  process.exit(1)
})
