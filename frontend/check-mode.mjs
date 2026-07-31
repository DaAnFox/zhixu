/**
 * 检查当前编辑器的模式和表格相关样式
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
  if (await folders.count() > 0) await folders.first().click();
  await page.waitForTimeout(300);
  const docs = page.locator('.tree-item.doc-item');
  if (await docs.count() > 0) await docs.first().click();
  await page.waitForTimeout(3000);
  
  // 检查编辑器模式
  const modeInfo = await page.evaluate(() => {
    const r = {};
    
    // 检查 ne-engine 上的类名
    const engine = document.querySelector('.ne-engine');
    if (engine) {
      r.engineClasses = engine.className;
      r.hasBrickDelegation = engine.classList.contains('ne-brick-delegation');
    }
    
    // 检查 ne-editor-body 上的类名
    const body = document.querySelector('.ne-editor-body');
    if (body) {
      r.bodyClasses = body.className;
      r.bodyParentClasses = body.parentElement?.className;
    }
    
    // 检查 ne-table-inner-wrap 样式
    const tableInnerWraps = document.querySelectorAll('ne-table-inner-wrap');
    r.tableInnerWraps = Array.from(tableInnerWraps).map(el => ({
      exists: true,
      computedOverflowX: getComputedStyle(el).overflowX,
      computedOverflowY: getComputedStyle(el).overflowY
    }));
    
    // 检查 ne-table-box 样式
    const tableBoxes = document.querySelectorAll('ne-table-box');
    r.tableBoxes = Array.from(tableBoxes).map(el => ({
      exists: true,
      computedDisplay: getComputedStyle(el).display,
      rect: el.getBoundingClientRect()
    }));
    
    // 检查 ne-codeblock 样式
    const codeblocks = document.querySelectorAll('.ne-codeblock');
    r.codeblocks = Array.from(codeblocks).map(el => ({
      exists: true,
      computedOverflow: getComputedStyle(el).overflow,
      rect: el.getBoundingClientRect()
    }));
    
    return r;
  });
  
  console.log('=== 编辑器模式检查 ===');
  console.log('Engine classes:', modeInfo.engineClasses);
  console.log('Has brick delegation:', modeInfo.hasBrickDelegation);
  console.log('Body classes:', modeInfo.bodyClasses);
  console.log('\nTable inner wraps:', JSON.stringify(modeInfo.tableInnerWraps, null, 2));
  console.log('Table boxes:', JSON.stringify(modeInfo.tableBoxes, null, 2));
  console.log('Codeblocks:', JSON.stringify(modeInfo.codeblocks, null, 2));
  
  // 截图
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/editor-mode.png' });
  
  await browser.close();
}

main().catch(console.error);
