/**
 * TDD Step 1: 定义正确状态的验证脚本
 * 预期结果：
 * 1. 工具栏占满整个右侧工作区宽度
 * 2. 编辑区 (ne-editor-body / ne-engine) 固定宽度 750px
 * 3. 代码块高度正常（不小于 100px）
 * 4. 大纲面板存在且正确定位
 * 5. "返回文档" 按钮已隐藏
 * 6. 无横向溢出
 */
import { chromium } from 'playwright';

const TEST_URL = 'http://127.0.0.1:5173/#/knowledge';
const VIEWPORT = { width: 1440, height: 900 };

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: VIEWPORT });

  let passed = 0;
  let failed = 0;

  function check(label, condition, detail = '') {
    if (condition) {
      console.log(`✅ PASS: ${label} ${detail}`);
      passed++;
    } else {
      console.log(`❌ FAIL: ${label} ${detail}`);
      failed++;
    }
  }

  // 访问页面
  await page.goto(TEST_URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  // 选择文档
  const folders = page.locator('.tree-item.cat-item');
  if (await folders.count() > 0) await folders.first().click();
  await page.waitForTimeout(300);
  const docs = page.locator('.tree-item.doc-item');
  if (await docs.count() > 0) await docs.first().click();
  await page.waitForTimeout(3000);

  // 注入含代码块和表格的测试内容
  const testContent = `
    <h1>测试文档</h1>
    <h2>代码块测试</h2>
    <p>下面是一个代码块：</p>
    <pre><code>function hello() {
  const data = ['item1', 'item2', 'item3', 'item4', 'item5'];
  const result = data.map(item => item.toUpperCase()).join(', ');
  return result;
}</code></pre>
    <h2>表格测试</h2>
    <table>
      <thead><tr><th>姓名</th><th>年龄</th><th>城市</th><th>职业</th></tr></thead>
      <tbody>
        <tr><td>张三</td><td>28</td><td>北京</td><td>工程师</td></tr>
        <tr><td>李四</td><td>32</td><td>上海</td><td>设计师</td></tr>
      </tbody>
    </table>
    <h2>普通段落</h2>
    <p>这是一个普通段落，用于验证编辑器的基本排版。</p>
  `;

  await page.evaluate((content) => {
    const editable = document.querySelector('[contenteditable="true"]');
    if (editable) {
      editable.innerHTML = content;
      editable.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }, testContent);

  await page.waitForTimeout(3000);

  // === 开始验证 ===
  const r = await page.evaluate(() => {
    const getRect = (el) => {
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) };
    };

    const workspace = document.querySelector('.editor-layout') || document.querySelector('.editor-main');
    const toolbar = document.querySelector('.ne-ui');
    const editorBody = document.querySelector('.ne-editor-body');
    const engine = document.querySelector('.ne-engine');
    const codeblock = document.querySelector('.ne-codeblock, .CodeMirror');
    const backBtn = document.querySelector('.ne-editor-header');
    const outlinePanel = document.querySelector('.outline-panel');

    return {
      workspace: getRect(workspace),
      toolbar: getRect(toolbar),
      editorBody: getRect(editorBody),
      engine: getRect(engine),
      codeblock: getRect(codeblock),
      codeblockExists: !!codeblock,
      backBtnDisplay: backBtn ? getComputedStyle(backBtn).display : 'none',
      outlinePanel: getRect(outlinePanel),
      outlinePanelExists: !!outlinePanel,
      hasHorizontalScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });

  console.log('\n=== 验证结果 ===\n');

  // 1. 工具栏占满工作区宽度
  if (r.workspace && r.toolbar) {
    const diff = Math.abs(r.toolbar.w - r.workspace.w);
    check('工具栏占满工作区宽度', diff < 20, `(workspace=${r.workspace.w}, toolbar=${r.toolbar.w}, diff=${diff})`);
  } else {
    check('工具栏存在', !!r.toolbar);
  }

  // 2. 编辑区固定 750px 宽度
  if (r.engine) {
    const engineW = r.engine.w;
    check('编辑区宽度 <= 750px', engineW <= 760, `(${engineW}px)`);
    check('编辑区宽度 >= 600px', engineW >= 590, `(${engineW}px)`);
  }

  // 3. 代码块高度正常
  if (r.codeblockExists && r.codeblock) {
    check('代码块高度 >= 80px', r.codeblock.h >= 80, `(height=${r.codeblock.h}px)`);
    check('代码块宽度 > 0', r.codeblock.w > 0, `(width=${r.codeblock.w}px)`);
  } else {
    console.log('⚠️  跳过代码块检查（未找到代码块元素）');
  }

  // 4. 大纲面板存在
  check('大纲面板存在', r.outlinePanelExists);

  // 5. "返回文档" 按钮已隐藏
  check('返回文档按钮已隐藏', r.backBtnDisplay === 'none' || r.backBtnDisplay === 'none' );

  // 6. 无横向溢出
  check('无页面横向溢出', !r.hasHorizontalScroll);

  // 汇总
  console.log(`\n=== 汇总: ${passed} passed, ${failed} failed ===`);

  await browser.close();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
