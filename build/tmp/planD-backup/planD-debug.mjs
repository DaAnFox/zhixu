/**
 * 调试：CSSOM 删除项目表格规则失败原因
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

  const debug = await page.evaluate(() => {
    const result = []
    for (let si = 0; si < document.styleSheets.length; si++) {
      const sheet = document.styleSheets[si]
      try {
        const rules = sheet.cssRules
        const tableRuleIdx = []
        for (let i = 0; i < rules.length; i++) {
          const sel = rules[i].selectorText || ''
          if (sel.includes('ne-table')) tableRuleIdx.push(i)
        }
        result.push({ sheet: si, ruleCount: rules.length, tableRuleCount: tableRuleIdx.length, tableIdx: tableRuleIdx.slice(0, 8) })
      } catch (e) {
        result.push({ sheet: si, error: String(e).slice(0, 80) })
      }
    }
    return result
  })
  console.log('styleSheets 概览:', JSON.stringify(debug, null, 2))

  // 尝试删除并捕获错误（注意：CSSStyleSheet.deleteRule 而非 cssRules.deleteRule）
  const delResult = await page.evaluate(() => {
    const out = []
    for (const sheet of document.styleSheets) {
      try {
        const rules = sheet.cssRules
        const toRemove = []
        for (let i = 0; i < rules.length; i++) {
          const sel = rules[i].selectorText || ''
          if (sel.includes('[data-v') && sel.includes('ne-table-wrap')) toRemove.push(i)
        }
        for (let i = toRemove.length - 1; i >= 0; i--) {
          try {
            sheet.deleteRule(toRemove[i])
            out.push({ ok: 'deleted', idx: toRemove[i] })
          } catch (e) {
            out.push({ fail: String(e).slice(0, 100), idx: toRemove[i] })
          }
        }
      } catch (e) {
        out.push({ sheetError: String(e).slice(0, 100) })
      }
    }
    return out
  })
  console.log('删除结果:', JSON.stringify(delResult, null, 2))

  // 验证是否删除
  const verify = await page.evaluate(() => {
    let found = 0
    for (const sheet of document.styleSheets) {
      try {
        for (const rule of sheet.cssRules) {
          const sel = rule.selectorText || ''
          if (sel.includes('ne-table-wrap') && sel.includes('[data-v')) found++
        }
      } catch (e) { /* noop */ }
    }
    return found
  })
  console.log('删除后残留 ne-table-wrap 规则数:', verify)

  await browser.close()
}

main().catch((e) => {
  console.error('脚本异常:', e)
  process.exit(1)
})
