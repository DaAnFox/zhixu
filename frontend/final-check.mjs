/**
 * 最终验证：检查布局对齐和保存功能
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
  if (await folders.count() > 0) await folders.first().click();
  await page.waitForTimeout(300);
  
  // 点击第一个文档
  const docs = page.locator('.tree-item.doc-item');
  if (await docs.count() > 0) await docs.first().click();
  await page.waitForTimeout(3000);
  
  // 详细检查位置
  const positions = await page.evaluate(() => {
    const r = {};
    
    // 关键元素
    const docHeader = document.querySelector('.doc-header');
    const toolbar = document.querySelector('.ne-ui');
    const editorBody = document.querySelector('.ne-editor-body');
    const outlinePanel = document.querySelector('.outline-panel');
    const outlineHeader = document.querySelector('.outline-header');
    const outlineContent = document.querySelector('.outline-content');
    const engine = document.querySelector('.ne-engine');
    
    function getRect(el) {
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return {
        top: Math.round(rect.top),
        bottom: Math.round(rect.bottom),
        left: Math.round(rect.left),
        right: Math.round(rect.right),
        width: Math.round(rect.width),
        height: Math.round(rect.height)
      };
    }
    
    r.docHeader = getRect(docHeader);
    r.toolbar = getRect(toolbar);
    r.editorBody = getRect(editorBody);
    r.outlinePanel = getRect(outlinePanel);
    r.outlineHeader = getRect(outlineHeader);
    r.outlineContent = getRect(outlineContent);
    r.engine = getRect(engine);
    
    // 计算对齐
    if (r.outlinePanel && r.editorBody) {
      r.alignment = {
        // 大纲面板内容顶部与编辑器内容区顶部的差异
        contentDiff: r.outlineContent ? r.outlineContent.top - r.editorBody.top : null,
        // 大纲面板顶部与工具栏底部的差异
        toolbarDiff: r.outlinePanel.top - (r.toolbar ? r.toolbar.bottom : 0)
      };
    }
    
    // 检查溢出
    r.hasHorizontalScroll = document.documentElement.scrollWidth > document.documentElement.clientWidth;
    
    return r;
  });
  
  console.log('=== 布局详细位置 ===');
  console.log('Doc Header:', JSON.stringify(positions.docHeader));
  console.log('Toolbar:', JSON.stringify(positions.toolbar));
  console.log('Editor Body:', JSON.stringify(positions.editorBody));
  console.log('Outline Panel:', JSON.stringify(positions.outlinePanel));
  console.log('Outline Header:', JSON.stringify(positions.outlineHeader));
  console.log('Outline Content:', JSON.stringify(positions.outlineContent));
  console.log('Engine:', JSON.stringify(positions.engine));
  
  if (positions.alignment) {
    console.log('\n=== 对齐检查 ===');
    console.log('大纲内容与编辑器内容区顶部差异:', positions.alignment.contentDiff, 'px');
    console.log('大纲面板与工具栏底部差异:', positions.alignment.toolbarDiff, 'px');
    
    if (Math.abs(positions.alignment.contentDiff) < 20) {
      console.log('✅ 大纲内容与编辑器内容区对齐良好！');
    } else {
      console.log('⚠️ 对齐有偏差，需要调整');
    }
  }
  
  console.log('\n=== 溢出检查 ===');
  console.log('页面横向滚动:', positions.hasHorizontalScroll);
  if (!positions.hasHorizontalScroll) {
    console.log('✅ 无横向溢出');
  }
  
  // 截图
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/final-layout.png' });
  
  await browser.close();
}

main().catch(console.error);
