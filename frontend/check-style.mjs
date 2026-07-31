/**
 * 检查 outline-panel 的实际样式
 */
import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  
  await page.goto('http://127.0.0.1:5174/#/knowledge');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1000);
  
  // 点击第一个分类和文档
  const folders = page.locator('.tree-item.cat-item');
  if (await folders.count() > 0) {
    await folders.first().click();
    await page.waitForTimeout(300);
  }
  const docs = page.locator('.tree-item.doc-item');
  if (await docs.count() > 0) {
    await docs.first().click();
    await page.waitForTimeout(3000);
  }
  
  // 检查 outline-panel 的样式
  const result = await page.evaluate(() => {
    const r = {};
    const outline = document.querySelector('.outline-panel');
    if (outline) {
      const cs = getComputedStyle(outline);
      const rect = outline.getBoundingClientRect();
      r.outlineComputed = {
        position: cs.position,
        top: cs.top,
        marginTop: cs.marginTop,
        transform: cs.transform,
        display: cs.display,
        width: cs.width,
        height: cs.height
      };
      r.outlineRect = {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height)
      };
      // 检查内联样式
      r.outlineInlineStyle = outline.getAttribute('style');
      // 检查所有样式表
      const sheets = document.styleSheets;
      let matchedRules = [];
      for (let i = 0; i < sheets.length; i++) {
        try {
          const rules = sheets[i].cssRules;
          for (let j = 0; j < rules.length; j++) {
            const rule = rules[j];
            if (rule.selectorText && rule.selectorText.includes('outline-panel')) {
              matchedRules.push({
                selector: rule.selectorText,
                cssText: rule.cssText.substring(0, 200)
              });
            }
          }
        } catch (e) {
          // 跨域样式表，跳过
        }
      }
      r.matchedRules = matchedRules;
    }
    return r;
  });
  
  console.log('=== Outline Panel 样式检查 ===');
  console.log('Computed Style:', JSON.stringify(result.outlineComputed, null, 2));
  console.log('Rect:', JSON.stringify(result.outlineRect, null, 2));
  console.log('Inline Style:', result.outlineInlineStyle);
  console.log('Matched Rules:', result.matchedRules);
  
  // 检查是否有 scoped 样式问题
  const wrapper = await page.evaluate(() => {
    const w = document.querySelector('.editor-wrapper');
    if (w) {
      return {
        children: Array.from(w.children).map(c => ({
          tag: c.tagName,
          class: c.className,
          styles: c.getAttribute('style')
        }))
      };
    }
    return null;
  });
  
  console.log('\n=== Editor Wrapper Children ===');
  console.log(JSON.stringify(wrapper, null, 2));
  
  await browser.close();
}

main().catch(console.error);
