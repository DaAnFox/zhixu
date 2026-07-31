/**
 * 测试保存功能
 */
import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  
  // 监听 console 消息
  const consoleMessages = [];
  page.on('console', msg => {
    consoleMessages.push({ type: msg.type(), text: msg.text() });
    if (msg.type() === 'error') {
      console.log('❌ Console Error:', msg.text());
    }
  });
  
  // 监听网络请求
  const networkRequests = [];
  page.on('request', req => {
    networkRequests.push({ url: req.url(), method: req.method() });
  });
  
  await page.goto('http://127.0.0.1:5174/#/knowledge');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1000);
  
  // 点击第一个分类
  const folders = page.locator('.tree-item.cat-item');
  if (await folders.count() > 0) {
    await folders.first().click();
    await page.waitForTimeout(300);
  }
  
  // 点击第一个文档
  const docs = page.locator('.tree-item.doc-item');
  if (await docs.count() > 0) {
    await docs.first().click();
    await page.waitForTimeout(3000);
  }
  
  console.log('=== 页面加载完成 ===');
  console.log('Console 消息数:', consoleMessages.length);
  console.log('网络请求数:', networkRequests.length);
  
  // 检查编辑器是否加载
  const editorReady = await page.evaluate(() => {
    const neEditor = document.querySelector('.ne-editor');
    const neBody = document.querySelector('.ne-editor-body');
    return {
      hasEditor: !!neEditor,
      hasBody: !!neBody,
      bodyContent: neBody ? neBody.innerHTML.substring(0, 200) : 'N/A'
    };
  });
  
  console.log('编辑器状态:', JSON.stringify(editorReady, null, 2));
  
  // 模拟编辑内容
  console.log('\n=== 模拟编辑 ===');
  const editResult = await page.evaluate(() => {
    // 找到编辑器的 contenteditable 区域
    const editable = document.querySelector('[contenteditable="true"]');
    if (!editable) return { success: false, error: '找不到 contenteditable 元素' };
    
    // 清空并输入新内容
    editable.innerHTML = '<p>测试保存功能 - ' + new Date().toISOString() + '</p>';
    return { success: true };
  });
  
  console.log('编辑结果:', editResult);
  
  // 等待保存
  console.log('等待 3 秒让保存触发...');
  await page.waitForTimeout(3000);
  
  // 检查是否有保存相关的错误
  const saveCheck = await page.evaluate(() => {
    // 检查是否有 loading 状态
    const loading = document.querySelector('.loading-spinner');
    const isLoading = !!loading;
    
    // 检查 console 是否有错误
    return { isLoading };
  });
  
  console.log('保存后状态:', JSON.stringify(saveCheck, null, 2));
  
  // 检查网络请求中是否有保存请求
  const saveRequests = networkRequests.filter(r => 
    r.url.includes('UpdateKnowledge') || 
    r.url.includes('save') ||
    r.url.includes('knowledge')
  );
  console.log('保存相关请求:', saveRequests.length);
  
  // 截图
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/test-save.png' });
  
  // 显示所有 console 错误
  const errors = consoleMessages.filter(m => m.type === 'error');
  if (errors.length > 0) {
    console.log('\n=== Console 错误 ===');
    errors.forEach(e => console.log('  ', e.text.substring(0, 200)));
  }
  
  await browser.close();
}

main().catch(console.error);
