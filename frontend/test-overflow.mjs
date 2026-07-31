/**
 * 创建含代码块和表格的测试文档，验证溢出问题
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
  
  // 点击第一个文档
  const docs = page.locator('.tree-item.doc-item');
  if (await docs.count() > 0) {
    await docs.first().click();
    await page.waitForTimeout(3000);
  }
  
  // 设置测试内容（包含代码块和表格）
  const testContent = `
    <h1>测试文档</h1>
    <h2>代码块测试</h2>
    <p>下面是一个很长的代码块，应该可以横向滚动而不溢出：</p>
    <pre><code>function veryLongFunctionName() {
  const veryLongVariableName = '这是一个非常长的字符串，用于测试代码块的横向滚动功能是否正常工作';
  const anotherLongVariable = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
  return veryLongVariableName + anotherLongVariable.join(', ');
}</code></pre>
    <h2>表格测试</h2>
    <p>下面是一个宽表格，应该可以横向滚动：</p>
    <table>
      <thead>
        <tr>
          <th>列1</th><th>列2</th><th>列3</th><th>列4</th><th>列5</th><th>列6</th><th>列7</th><th>列8</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>数据1</td><td>数据2</td><td>数据3</td><td>数据4</td><td>数据5</td><td>数据6</td><td>数据7</td><td>数据8</td>
        </tr>
        <tr>
          <td>更多数据</td><td>更多数据</td><td>更多数据</td><td>更多数据</td><td>更多数据</td><td>更多数据</td><td>更多数据</td><td>更多数据</td>
        </tr>
      </tbody>
    </table>
    <h2>普通段落</h2>
    <p>这是一个普通段落，用于验证编辑器的基本排版功能。Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.</p>
  `;
  
  // 设置内容
  await page.evaluate((content) => {
    // 找到 contenteditable 元素并设置内容
    const editable = document.querySelector('[contenteditable="true"]');
    if (editable) {
      editable.innerHTML = content;
      // 触发 input 事件
      editable.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }, testContent);
  
  // 等待保存
  await page.waitForTimeout(3000);
  
  // 截图
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/test-overflow.png' });
  
  // 检查溢出
  const overflowResult = await page.evaluate(() => {
    const r = {};
    
    // 检查代码块
    const pre = document.querySelector('pre');
    if (pre) {
      const rect = pre.getBoundingClientRect();
      const parentRect = pre.parentElement?.getBoundingClientRect();
      r.pre = {
        width: Math.round(rect.width),
        parentWidth: parentRect ? Math.round(parentRect.width) : 'N/A',
        overflow: rect.width > (parentRect?.width || 9999)
      };
    }
    
    // 检查表格
    const table = document.querySelector('table');
    if (table) {
      const rect = table.getBoundingClientRect();
      const parentRect = table.parentElement?.getBoundingClientRect();
      r.table = {
        width: Math.round(rect.width),
        parentWidth: parentRect ? Math.round(parentRect.width) : 'N/A',
        overflow: rect.width > (parentRect?.width || 9999)
      };
    }
    
    // 检查页面是否有横向滚动
    r.pageScrollWidth = document.documentElement.scrollWidth;
    r.pageClientWidth = document.documentElement.clientWidth;
    r.hasHorizontalScroll = document.documentElement.scrollWidth > document.documentElement.clientWidth;
    
    // 检查编辑器容器
    const engine = document.querySelector('.ne-engine');
    if (engine) {
      r.engineWidth = engine.offsetWidth;
      r.engineScrollWidth = engine.scrollWidth;
      r.engineHasOverflow = engine.scrollWidth > engine.clientWidth;
    }
    
    // 检查所有可能溢出的容器
    const containers = document.querySelectorAll('.ne-engine, .ne-editor-body, .ne-engine-wrap');
    r.containers = Array.from(containers).map(c => ({
      class: c.className.substring(0, 50),
      clientWidth: c.clientWidth,
      scrollWidth: c.scrollWidth,
      overflow: c.scrollWidth > c.clientWidth
    }));
    
    return r;
  });
  
  console.log('=== 溢出检查结果 ===');
  console.log('Pre/Code:', JSON.stringify(overflowResult.pre));
  console.log('Table:', JSON.stringify(overflowResult.table));
  console.log('页面横向滚动:', overflowResult.hasHorizontalScroll);
  console.log('Engine 宽度:', overflowResult.engineWidth);
  console.log('Engine 溢出:', overflowResult.engineHasOverflow);
  console.log('容器状态:', JSON.stringify(overflowResult.containers, null, 2));
  
  // 结论
  console.log('\n=== 结论 ===');
  if (!overflowResult.hasHorizontalScroll && !overflowResult.engineHasOverflow) {
    console.log('✅ 无溢出问题');
  } else {
    console.log('❌ 存在溢出问题！');
  }
  
  await browser.close();
}

main().catch(console.error);
