/**
 * 检查大纲内容
 */
import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  
  await page.goto('http://127.0.0.1:5174/#/knowledge');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1000);
  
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
  
  // 检查大纲相关元素
  const result = await page.evaluate(() => {
    const r = {};
    
    // outline-content 内容
    const outlineContent = document.querySelector('.outline-content');
    if (outlineContent) {
      r.outlineContentHTML = outlineContent.innerHTML.substring(0, 500);
      r.outlineContentChildCount = outlineContent.children.length;
    }
    
    // 检查所有大纲相关类
    const selectors = ['.outline-panel', '.outline-header', '.outline-content', '.outline-list', '.outline-item', '.outline-empty'];
    r.elements = {};
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      r.elements[sel] = el ? {
        exists: true,
        text: el.textContent.trim().substring(0, 100),
        rect: el.getBoundingClientRect()
      } : { exists: false };
    }
    
    // 检查编辑器中是否有标题元素
    const headings = document.querySelectorAll('.ne-editor-body h1, .ne-editor-body h2, .ne-editor-body h3');
    r.editorHeadings = Array.from(headings).map(h => ({
      tag: h.tagName,
      text: h.textContent.trim().substring(0, 50)
    }));
    
    return r;
  });
  
  console.log('=== 大纲内容检查 ===');
  console.log('Outline Content HTML:', result.outlineContentHTML);
  console.log('Outline Content Child Count:', result.outlineContentChildCount);
  console.log('\n元素状态:');
  for (const [sel, info] of Object.entries(result.elements)) {
    if (info.exists) {
      console.log(`  ${sel}: 存在, text="${info.text.substring(0, 50)}"`);
    } else {
      console.log(`  ${sel}: 不存在`);
    }
  }
  console.log('\n编辑器标题:', result.editorHeadings);
  
  // 截图
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/layout-final.png' });
  
  await browser.close();
}

main().catch(console.error);
