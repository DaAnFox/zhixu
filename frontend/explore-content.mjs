/**
 * 检查 editorRef.value 的结构和可用方法
 */
import { chromium } from 'playwright';

const TEST_URL = 'http://127.0.0.1:5173/#/knowledge';

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  await page.goto(TEST_URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  // 选择文档
  const folders = page.locator('.tree-item.cat-item');
  if (await folders.count() > 0) await folders.first().click();
  await page.waitForTimeout(300);
  const docs = page.locator('.tree-item.doc-item');
  if (await docs.count() > 0) await docs.first().click();
  await page.waitForTimeout(3000);

  // 等待更长时间让编辑器完全加载
  await page.waitForTimeout(2000);

  // 检查 DOM 中的所有内容
  const analysis = await page.evaluate(() => {
    const results = {};

    // 检查 engine 内容
    const engine = document.querySelector('.ne-engine');
    if (engine) {
      results.engineChildCount = engine.children.length;
      results.engineChildren = Array.from(engine.children).map(c => c.tagName);
      results.engineFirstChild = engine.firstElementChild?.tagName;
      results.engineFirstChildHTML = engine.firstElementChild?.innerHTML?.substring(0, 200);
      results.engineLastChild = engine.lastElementChild?.tagName;
      
      // 检查是否有代码块
      results.codeMirrorCount = engine.querySelectorAll('.CodeMirror').length;
      results.neCodeblockCount = engine.querySelectorAll('.ne-codeblock').length;
      results.codeTagsCount = engine.querySelectorAll('pre, code').length;
      results.tableCount = engine.querySelectorAll('ne-table-box, ne-table-wrap').length;
      
      // 获取 engine 完整 HTML
      results.engineFullHTML = engine.innerHTML.substring(0, 1000);
    }

    // 检查 ne-editor 结构
    const neEditor = document.querySelector('.ne-editor');
    if (neEditor) {
      results.neEditorChildren = Array.from(neEditor.children).map(c => ({
        tag: c.tagName,
        class: (c.className || '').toString().substring(0, 50)
      }));
    }

    // 检查 body 结构
    const body = document.querySelector('.ne-editor-body');
    if (body) {
      results.bodyChildren = Array.from(body.children).map(c => ({
        tag: c.tagName,
        class: (c.className || '').toString().substring(0, 50)
      }));
    }

    return results;
  });

  console.log('=== DOM 内容分析 ===\n');
  console.log(JSON.stringify(analysis, null, 2));

  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/content-analysis.png' });
  console.log('\n截图已保存');

  await browser.close();
}

main().catch(console.error);
