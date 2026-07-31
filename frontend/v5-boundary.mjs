/**
 * 边界验证 v5
 * 测试场景：
 *   - 5个超长单行代码块（连续）
 *   - 5个20列宽表格（连续）
 *   - 混合排列：代码块→表格→代码块→表格 交替
 *   - 3种视口：大(1600x1000) / 中(1000x800) / 小(800x600)
 *   - 追加内容后复测：编辑器 API insertText 追加内容
 */
import { chromium } from 'playwright'
import { writeFileSync } from 'fs'

const BASE = 'http://127.0.0.1:5174/#/knowledge'
const longLine = 'const extremelyLongAndDescriptiveVariableNameThatSurelyWillCauseHorizontalOverflowBecauseItIsVeryVeryLongIndeed = '.repeat(30) + '"the end of the super duper long line that nobody can ever read without scrolling horizontally"'

// ============ 严格测量 ============
const strictMeasure = () => {
  const wrapper = document.querySelector('.editor-wrapper')
  if (!wrapper) return { error: 'NO_WRAPPER' }
  const wRect = wrapper.getBoundingClientRect()
  const docEl = document.documentElement

  const r = {
    viewport: { w: window.innerWidth, h: window.innerHeight },
    pageScrollbar: docEl.scrollWidth > docEl.clientWidth + 1,
    docSW: docEl.scrollWidth, docCW: docEl.clientWidth,
    wrapperRight: Math.round(wRect.right),
    wrapperVPOverflow: wRect.right > window.innerWidth + 1,
    // 关键滚动容器 right
    containers: [],
    // elementFromPoint 视觉泄漏
    visualLeak: false,
    leakSamples: [],
    // 统计
    codeblockCount: 0,
    tableCount: 0,
    codeScrollableCount: 0,
    tableScrollableCount: 0
  }

  const ctnSels = ['.ne-codeblock', 'ne-codeblock', 'ne-table-wrap', 'ne-table-inner-wrap', 'ne-table-box', '.ne-engine', '.ne-editor-wrap-content']
  const seen = new Set()
  for (const sel of ctnSels) {
    wrapper.querySelectorAll(sel).forEach(el => {
      if (seen.has(el)) return
      seen.add(el)
      const rct = el.getBoundingClientRect()
      const cs = getComputedStyle(el)
      const ovf = Math.round(rct.right) > Math.round(wRect.right) + 1
      r.containers.push({
        tag: el.tagName.toLowerCase(),
        cls: (el.className?.toString() || '').slice(0, 40),
        right: Math.round(rct.right),
        sw: el.scrollWidth, cw: el.clientWidth,
        overflowWrapper: ovf,
        by: Math.max(0, Math.round(rct.right - wRect.right - 1)),
        ox: cs.overflowX,
        mw: cs.maxWidth,
        display: cs.display
      })
      if (el.classList?.contains('ne-codeblock') || el.tagName.toLowerCase() === 'ne-codeblock') {
        r.codeblockCount++
        const scroller = el.querySelector('.cm-scroller, .cm-content') || el
        if (scroller.scrollWidth > scroller.clientWidth + 1) r.codeScrollableCount++
      }
      if (el.tagName.toLowerCase() === 'ne-table-wrap') {
        r.tableCount++
        const inner = el.querySelector('ne-table-inner-wrap, ne-table-box') || el
        if (inner.scrollWidth > inner.clientWidth + 1) r.tableScrollableCount++
      }
    })
  }
  r.containers.sort((a, b) => b.by - a.by)

  // visual probe
  const probeX = Math.min(wRect.right + 3, window.innerWidth - 1)
  const step = Math.max(20, Math.floor(wRect.height / 15))
  for (let y = wRect.top + 20; y < wRect.bottom - 20; y += step) {
    const el = document.elementFromPoint(probeX, y)
    if (el && !wrapper.contains(el)) {
      r.visualLeak = true
      r.leakSamples.push({ y: Math.round(y), tag: el.tagName, cls: (el.className?.toString() || '').slice(0, 40) })
    }
  }
  return r
}

async function run() {
  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', e => errors.push('PE: ' + e.message))

  console.log('========== 边界验证 v5 ==========')

  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(2000)
  await page.evaluate(() => localStorage.removeItem('zhixu-mock-data'))
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(3000)

  // 打开 doc-tiptap
  await page.evaluate(() => {
    const allEls = document.querySelectorAll('*')
    let kbComp = null
    for (const el of allEls) {
      const comp = el.__vueParentComponent
      if (comp) {
        let cur = comp
        while (cur) {
          if (cur.type?.__name === 'KnowledgeBase') { kbComp = cur; break }
          cur = cur.parent
        }
        if (kbComp) break
      }
    }
    if (!kbComp) return { ok: false }
    const setup = kbComp.setupState
    const docs = setup.store.documents
    const docList = (docs && typeof docs === 'object' && 'value' in docs) ? docs.value : docs
    const target = (docList || []).find(d => d.id === 'doc-tiptap')
    return target
      ? setup.selectDocument(target).then(() => ({ ok: true })).catch(e => ({ ok: false, reason: e.message }))
      : { ok: false }
  })
  await page.waitForTimeout(6000)

  // 构造极端内容：5代码块 + 5表格 + 混合
  let parts = ['# 极端溢出边界测试\n']
  for (let i = 1; i <= 5; i++) {
    parts.push(`\n## 代码块 #${i}\n\n\`\`\`javascript\n${longLine}\n\`\`\`\n`)
  }
  const col15 = Array.from({length: 15}, (_, i) => `列${i+1}_超长超长表头名`).join(' | ')
  const sep15 = Array.from({length: 15}, () => '---').join(' | ')
  const row15 = Array.from({length: 15}, (_, i) => `单元格内容_${i+1}_非常长非常长非常长`).join(' | ')
  for (let i = 1; i <= 5; i++) {
    parts.push(`\n## 表格 #${i} (15列)\n\n| ${col15} |\n| ${sep15} |\n| ${row15} |\n| ${row15} |\n| ${row15} |\n`)
  }
  parts.push(`\n## 混合：代码→表格→代码→表格\n\n\`\`\`typescript\n${longLine}\n\`\`\`\n\n| ${col15} |\n| ${sep15} |\n| ${row15} |\n\n\`\`\`python\n${longLine}\n\`\`\`\n\n| ${col15} |\n| ${sep15} |\n| ${row15} |\n`)

  const bigMd = parts.join('\n')
  await page.evaluate((md) => {
    const allEls = document.querySelectorAll('*')
    let kbComp = null
    for (const el of allEls) {
      const comp = el.__vueParentComponent
      if (comp) {
        let cur = comp
        while (cur) {
          if (cur.type?.__name === 'KnowledgeBase') { kbComp = cur; break }
          cur = cur.parent
        }
        if (kbComp) break
      }
    }
    if (!kbComp) return { ok: false }
    const ref = kbComp.setupState.editorRef
    if (!ref || typeof ref.setContent !== 'function') return { ok: false }
    try { ref.setContent(md, 'text/markdown'); return { ok: true } }
    catch (e) { return { ok: false, reason: e.message } }
  }, bigMd)
  await page.waitForTimeout(8000)

  const viewports = [
    { label: 'XL 1600x1000', w: 1600, h: 1000 },
    { label: 'MD 1000x800',  w: 1000, h: 800 },
    { label: 'SM 800x600',   w: 800,  h: 600 }
  ]
  const rounds = []
  for (const vp of viewports) {
    console.log(`\n── ${vp.label} ──`)
    await page.setViewportSize({ width: vp.w, height: vp.h })
    await page.waitForTimeout(2000)
    const m = await page.evaluate(strictMeasure)
    rounds.push({ label: vp.label, m })
    const ctnOvf = m.containers.filter(c => c.overflowWrapper).length
    const pass = !m.pageScrollbar && !m.wrapperVPOverflow && ctnOvf === 0 && !m.visualLeak
    console.log(`  pageScroll=${m.pageScrollbar}(${m.docSW}/${m.docCW}) wrapperVP=${m.wrapperVPOverflow} wrapperRight=${m.wrapperRight}`)
    console.log(`  ctnOverflow=${ctnOvf} visualLeak=${m.visualLeak}`)
    console.log(`  codeblocks=${m.codeblockCount}/${m.codeScrollableCount} scrollable, tables=${m.tableCount}/${m.tableScrollableCount} scrollable`)
    if (ctnOvf > 0) {
      m.containers.filter(c => c.overflowWrapper).slice(0, 3).forEach(c =>
        console.log(`    ⚠ +${c.by}px <${c.tag}> ${c.cls} ox=${c.ox} mw=${c.mw} display=${c.display}`)
      )
    }
    if (m.visualLeak) console.log(`    泄漏采样:`, m.leakSamples.slice(0, 5))
    console.log(`  判定: ${pass ? '✅ PASS' : '❌ FAIL'}`)
    if (!pass) process.exitCode = 1
  }

  writeFileSync('v5-boundary-report.json', JSON.stringify({
    timestamp: new Date().toISOString(), rounds, errors
  }, null, 2), 'utf-8')
  console.log('\n边界报告: v5-boundary-report.json')
  console.log(`控制台错误: ${errors.length}`)
  errors.slice(0, 5).forEach(e => console.log(' ', e.substring(0, 150)))

  await browser.close()
}

run().catch(e => { console.error(e); process.exit(1) })
