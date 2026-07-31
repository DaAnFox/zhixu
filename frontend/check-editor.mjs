/**
 * 检查编辑器结构，找到正确的设置内容方式
 */
import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  
  await page.goto('http://127.0.0.1:5174/#/knowledge');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1000);
  
  // 点击第一个分类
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
  
  // 详细检查编辑器结构
  const structure = await page.evaluate(() => {
    const r = {};
    
    // 找到所有可编辑元素
    const editables = document.querySelectorAll('[contenteditable="true"]');
    r.editables = Array.from(editables).map(el => ({
      tag: el.tagName,
      class: el.className?.substring(0, 100),
      childCount: el.children.length,
      firstChild: el.firstChild?.nodeType === 3 ? 'text' : el.firstChild?.nodeName,
      innerHTMLLength: el.innerHTML.length
    }));
    
    // 找到 ne-engine 内部结构
    const engine = document.querySelector('.ne-engine');
    if (engine) {
      r.engineChildren = Array.from(engine.children).map(c => ({
        tag: c.tagName,
        class: c.className?.substring(0, 100),
        text: c.textContent?.substring(0, 100)
      }));
    }
    
    // 检查 ne-editor-body 的结构
    const body = document.querySelector('.ne-editor-body');
    if (body) {
      r.bodyChildren = Array.from(body.children).slice(0, 5).map(c => ({
        tag: c.tagName,
        class: c.className?.substring(0, 100),
        text: c.textContent?.substring(0, 50)
      }));
    }
    
    return r;
  });
  
  console.log('=== 编辑器结构 ===');
  console.log('ContentEditable 元素:', JSON.stringify(structure.editables, null, 2));
  console.log('Engine 子元素:', JSON.stringify(structure.engineChildren?.slice(0, 10), null, 2));
  console.log('Body 子元素:', JSON.stringify(structure.bodyChildren, null, 2));
  
  // 尝试找到正确的输入方式
  const inputTest = await page.evaluate(() => {
    // 查找所有可能的输入区域
    const selectors = [
      '.ne-engine',
      '.ne-editor-body', 
      '[contenteditable="true"]',
      'div[data-editable="true"]'
    ];
    
    const results = {};
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el) {
        results[sel] = {
          tag: el.tagName,
          innerHTMLLength: el.innerHTML?.length || 0,
          first200chars: el.innerHTML?.substring(0, 200) || 'empty'
        };
      }
    }
    
    return results;
  });
  
  console.log('\n=== 编辑器内容检查 ===');
  for (const [sel, info] of Object.entries(inputTest)) {
    console.log(`${sel}: tag=${info.tag}, contentLength=${info.innerHTMLLength}`);
    console.log(`  内容预览: ${info.first200chars.substring(0, 100)}...`);
  }
  
  // 截图
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/editor-structure.png' });
  
  await browser.close();
}

main().catch(console.error);
