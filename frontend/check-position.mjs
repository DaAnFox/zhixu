/**
 * 检查 outline 内容列表的精确位置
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
  
  // 详细检查位置
  const result = await page.evaluate(() => {
    const r = {};
    
    // outline-panel
    const outline = document.querySelector('.outline-panel');
    if (outline) {
      r.outline = outline.getBoundingClientRect();
      r.outlinePaddingTop = getComputedStyle(outline).paddingTop;
    }
    
    // outline-header
    const outlineHeader = document.querySelector('.outline-header');
    if (outlineHeader) {
      r.outlineHeader = outlineHeader.getBoundingClientRect();
    }
    
    // outline-content
    const outlineContent = document.querySelector('.outline-content');
    if (outlineContent) {
      r.outlineContent = outlineContent.getBoundingClientRect();
    }
    
    // outline-list (第一个大纲项)
    const outlineItem = document.querySelector('.outline-item');
    if (outlineItem) {
      r.outlineItem = outlineItem.getBoundingClientRect();
      r.outlineItemText = outlineItem.textContent.trim();
    }
    
    // ne-editor-body
    const body = document.querySelector('.ne-editor-body');
    if (body) {
      r.body = body.getBoundingClientRect();
    }
    
    // 工具栏
    const toolbar = document.querySelector('.ne-ui');
    if (toolbar) {
      r.toolbar = toolbar.getBoundingClientRect();
    }
    
    return r;
  });
  
  console.log('=== 位置详细检查 ===');
  console.log(`Outline Panel: top=${Math.round(result.outline?.top)}`);
  console.log(`  padding-top: ${result.outlinePaddingTop}`);
  console.log(`Outline Header: top=${Math.round(result.outlineHeader?.top)}, height=${Math.round(result.outlineHeader?.height)}`);
  console.log(`Outline Content: top=${Math.round(result.outlineContent?.top)}`);
  console.log(`Outline Item (第一个大纲项): top=${Math.round(result.outlineItem?.top)}, text="${result.outlineItemText}"`);
  console.log(`Editor Body: top=${Math.round(result.body?.top)}`);
  console.log(`Toolbar: top=${Math.round(result.toolbar?.top)}, height=${Math.round(result.toolbar?.height)}`);
  
  // 计算对齐差异
  if (result.outlineItem && result.body) {
    const diff = Math.round(result.outlineItem.top - result.body.top);
    console.log(`\n大纲项与 Editor Body 顶部差异: ${diff}px`);
    if (Math.abs(diff) < 10) {
      console.log('✅ 对齐良好！');
    } else {
      console.log(`❌ 需要调整 ${diff}px`);
    }
  }
  
  await browser.close();
}

main().catch(console.error);
